<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Scope;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionCancellation;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionState;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Branch\ApprovalExecutionBranchCollection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Branch\ApprovalExecutionBranchStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ApprovalExecutionCommandContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceWriteGuard;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ActivateRoutes;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CloseScope;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CompleteGraph;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\OpenScope;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\OpenSubflow;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskCompletionReason;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskStatus;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Util\Hasher;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @phpstan-import-type Scope from ApprovalExecutionScopeStore
 *
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalParallelExecutionTest
 */
#[Package('framework')]
class ApprovalScopeWriter
{
    /**
     * @param EntityRepository<ApprovalExecutionScopeCollection> $scopes
     * @param EntityRepository<ApprovalExecutionBranchCollection> $branches
     */
    public function __construct(
        private readonly Connection $connection,
        private readonly ApprovalExecutionStore $executions,
        private readonly ApprovalExecutionScopeStore $scopeStore,
        private readonly EntityRepository $scopes,
        private readonly EntityRepository $branches,
        private readonly ApprovalExecutionCancellation $cancellation,
        private readonly ApprovalInstanceWriteGuard $writeGuard,
    ) {
    }

    public function openScope(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution, OpenScope $step): void
    {
        $scopeId = $this->createScope($command->instanceId, $execution, $step->joinNodeId, $command->context);
        $this->executions->updateExecution($execution->id, ['status' => ApprovalNodeExecutionStatus::Completed->value, 'advanced' => true, 'openedScopeId' => $scopeId], $command->context);
        // Establish the subscription with the fork, so later arrivals can wake it even from an older outer snapshot.
        $this->executions->createExecution($command->instanceId, $step->joinNodeId, null, $execution->scopeId, $execution->branchId, $execution->generation, $command->context, $scopeId, ApprovalNodeExecutionStatus::AwaitingSignal);
        foreach ($step->routes as $route) {
            $branchId = Uuid::randomHex();
            $this->writeGuard->write($command->context, function (Context $writeContext) use ($scopeId, $branchId, $route): void {
                $this->branches->create([[
                    'id' => $branchId, 'scopeId' => $scopeId, 'connectionId' => $route['connectionId'],
                    'connectionHash' => Hasher::hash($route['connectionId'], 'sha256'), 'status' => ApprovalExecutionBranchStatus::Pending->value,
                ]], $writeContext);
            });
            $this->activate($command->instanceId, $route, $scopeId, $branchId, $execution->generation, $command->context);
        }
    }

    public function openSubflow(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution, OpenSubflow $subflow): void
    {
        $scopeId = $this->createScope($command->instanceId, $execution, $execution->nodeId, $command->context, $subflow->releaseId);
        $this->executions->updateExecution($execution->id, [
            'status' => ApprovalNodeExecutionStatus::AwaitingSignal->value,
            'openedScopeId' => $scopeId,
            'waitingScopeId' => $scopeId,
        ], $command->context);
        $this->executions->createExecution($command->instanceId, $subflow->startNodeId, null, $scopeId, null, $execution->generation, $command->context);
    }

    public function activateRoutes(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution, ActivateRoutes $step): void
    {
        foreach ($step->routes as $route) {
            $this->activate($command->instanceId, $route, $execution->scopeId, $execution->branchId, $execution->generation, $command->context);
        }
    }

    public function closeScope(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution, CloseScope $step): void
    {
        $scope = $this->scopeStore->scope($command->instanceId, $step->scopeId);
        if ($scope['status'] !== ApprovalExecutionScopeStatus::Open) {
            throw ApprovalFlowException::invalidExecutionScope($scope['joinNodeId'], 'The return boundary has already closed this scope.');
        }
        $this->cancellation->cancelWork($command->instanceId, $step->scopeId, $command->commandId, ApprovalTaskCompletionReason::SCOPE_RESOLVED, $command->context);
        $this->writeGuard->write($command->context, function (Context $writeContext) use ($step): void {
            $this->scopes->update([['id' => $step->scopeId, 'status' => ApprovalExecutionScopeStatus::Completed->value]], $writeContext);
        });
    }

    public function completeGraph(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution, CompleteGraph $step): ?ApprovalOutcome
    {
        $scope = $execution->scopeId === null ? null : $this->scopeStore->scope($command->instanceId, $execution->scopeId);
        if ($execution->waitingScopeId !== null || ($scope !== null && $scope['subflowReleaseId'] === null)) {
            throw ApprovalFlowException::invalidExecutionScope($execution->nodeId, 'A child scope must return before the process can complete.');
        }
        if ($scope !== null) {
            $this->recordGraphOutcome($execution->id, $step->outcome, $command->context);
            if ($step->outcome === ApprovalOutcome::Rejected) {
                $this->cancellation->reject($command);

                return $step->outcome;
            }

            $this->wakeScope($scope, $command->context, $step->outcome);

            return null;
        }

        $unsettled = $this->connection->fetchOne(
            'SELECT id FROM approval_flow_execution WHERE instance_id = :instance AND id <> :execution AND (advanced = 0 OR status NOT IN (:completed, :cancelled)) LIMIT 1 FOR UPDATE',
            ['instance' => Uuid::fromHexToBytes($command->instanceId), 'execution' => Uuid::fromHexToBytes($execution->id), 'completed' => ApprovalNodeExecutionStatus::Completed->value, 'cancelled' => ApprovalNodeExecutionStatus::Cancelled->value],
        );
        $openScope = $this->connection->fetchOne(
            'SELECT id FROM approval_flow_execution_scope WHERE instance_id = :instance AND status = :status LIMIT 1 FOR UPDATE',
            ['instance' => Uuid::fromHexToBytes($command->instanceId), 'status' => ApprovalExecutionScopeStatus::Open->value],
        );
        if ($unsettled !== false || $openScope !== false) {
            throw ApprovalFlowException::invalidNodeProgression($execution->id, 'Other node executions are still active.');
        }
        $pending = $this->connection->fetchOne(
            'SELECT task.id FROM approval_flow_task task INNER JOIN approval_flow_execution e ON e.id = task.execution_id WHERE e.instance_id = :instance AND task.status IN (:pending, :blocked) LIMIT 1 FOR UPDATE',
            ['instance' => Uuid::fromHexToBytes($command->instanceId), 'pending' => ApprovalTaskStatus::Pending->value, 'blocked' => ApprovalTaskStatus::Blocked->value],
        );
        if ($pending !== false) {
            throw ApprovalFlowException::invalidNodeProgression($execution->id, 'Approval tasks are still pending.');
        }
        $this->recordGraphOutcome($execution->id, $step->outcome, $command->context);

        return $step->outcome;
    }

    private function createScope(string $instanceId, ApprovalExecutionState $execution, string $joinNodeId, Context $context, ?string $subflowReleaseId = null): string
    {
        $id = Uuid::randomHex();
        $this->writeGuard->write($context, function (Context $writeContext) use ($id, $instanceId, $execution, $joinNodeId, $subflowReleaseId): void {
            $this->scopes->create([[
                'id' => $id,
                'instanceId' => $instanceId,
                'parentId' => $execution->scopeId,
                'generation' => $execution->generation,
                'joinNodeId' => $joinNodeId,
                'subflowReleaseId' => $subflowReleaseId,
                'status' => ApprovalExecutionScopeStatus::Open->value,
            ]], $writeContext);
        });

        return $id;
    }

    private function recordGraphOutcome(string $executionId, ApprovalOutcome $outcome, Context $context): void
    {
        $this->executions->updateExecution($executionId, ['status' => ApprovalNodeExecutionStatus::Completed->value, 'advanced' => true, 'outcome' => $outcome->value], $context);
    }

    /**
     * @param array{connectionId: string, nextNodeId: string} $route
     */
    private function activate(string $instanceId, array $route, ?string $scopeId, ?string $branchId, int $generation, Context $context): void
    {
        if ($scopeId !== null) {
            $scope = $this->scopeStore->scope($instanceId, $scopeId);
            if ($scope['status'] !== ApprovalExecutionScopeStatus::Open || $scope['generation'] !== $generation) {
                throw ApprovalFlowException::invalidExecutionScope($route['nextNodeId'], 'The activation belongs to an inactive scope generation.');
            }
            if ($scope['subflowReleaseId'] === null && $route['nextNodeId'] === $scope['joinNodeId']) {
                $this->arrive($scope, $branchId, $route['connectionId'], $context);

                return;
            }
        }
        $this->executions->createExecution($instanceId, $route['nextNodeId'], $route['connectionId'], $scopeId, $branchId, $generation, $context);
    }

    /**
     * @param Scope $scope
     */
    private function arrive(array $scope, ?string $branchId, string $connectionId, Context $context): void
    {
        $branch = $branchId === null ? false : $this->connection->fetchAssociative(
            'SELECT scope_id, status FROM approval_flow_execution_branch WHERE id = :id FOR UPDATE',
            ['id' => Uuid::fromHexToBytes($branchId)],
        );
        if ($branch === false || $branch['scope_id'] !== Uuid::fromHexToBytes($scope['id']) || $branch['status'] !== ApprovalExecutionBranchStatus::Pending->value) {
            throw ApprovalFlowException::invalidExecutionScope($scope['joinNodeId'], 'An arrival must resolve one active member of this scope.');
        }
        $this->writeGuard->write($context, function (Context $writeContext) use ($branchId, $connectionId): void {
            $this->branches->update([['id' => $branchId, 'status' => ApprovalExecutionBranchStatus::Arrived->value, 'arrivalConnectionId' => $connectionId]], $writeContext);
        });
        $this->wakeScope($scope, $context);
    }

    /**
     * @param Scope $scope
     */
    private function wakeScope(array $scope, Context $context, ?ApprovalOutcome $outcome = null): void
    {
        $waiting = $this->connection->fetchOne(
            'SELECT id FROM approval_flow_execution WHERE waiting_scope_id = :scope FOR UPDATE',
            ['scope' => Uuid::fromHexToBytes($scope['id'])],
        );
        if ($waiting === false) {
            throw ApprovalFlowException::invalidExecutionScope($scope['joinNodeId'], 'The scope return subscription is missing.');
        }
        $changes = ['status' => ApprovalNodeExecutionStatus::Waiting->value];
        if ($outcome !== null) {
            $changes['outcome'] = $outcome->value;
        }
        $this->executions->updateExecution(Uuid::fromBytesToHex($waiting), $changes, $context);
    }
}
