<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Branch\ApprovalExecutionBranchCollection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Branch\ApprovalExecutionBranchStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ApprovalExecutionCommandContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceWriteGuard;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeCollection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskCompletionReason;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskGroupWriter;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalParallelExecutionTest
 */
#[Package('framework')]
class ApprovalExecutionCancellation
{
    /**
     * @param EntityRepository<ApprovalExecutionScopeCollection> $scopes
     * @param EntityRepository<ApprovalExecutionBranchCollection> $branches
     */
    public function __construct(
        private readonly Connection $connection,
        private readonly ApprovalExecutionStore $executions,
        private readonly ApprovalTaskGroupWriter $taskGroups,
        private readonly EntityRepository $scopes,
        private readonly EntityRepository $branches,
        private readonly ApprovalInstanceWriteGuard $writeGuard,
    ) {
    }

    public function withdraw(string $instanceId, string $commandId, Context $context): void
    {
        $this->cancelWork($instanceId, null, $commandId, ApprovalTaskCompletionReason::REQUEST_WITHDRAWN, $context);
    }

    public function reject(ApprovalExecutionCommandContext $command): ApprovalOutcome
    {
        $this->cancelWork($command->instanceId, null, $command->commandId, ApprovalTaskCompletionReason::PROCESS_REJECTED, $command->context);

        return ApprovalOutcome::Rejected;
    }

    public function cancelWork(string $instanceId, ?string $scopeId, string $commandId, string $reason, Context $context): void
    {
        $scopeRows = $this->connection->fetchAllAssociative(
            'SELECT id, parent_id, status FROM approval_flow_execution_scope WHERE instance_id = :instance FOR UPDATE',
            ['instance' => Uuid::fromHexToBytes($instanceId)],
        );
        $closingScopeId = $scopeId === null ? null : Uuid::fromHexToBytes($scopeId);
        $parameters = ['instance' => Uuid::fromHexToBytes($instanceId)];
        $filter = '';
        $types = [];
        if ($closingScopeId === null) {
            $selected = array_column($scopeRows, 'id');
        } else {
            $descendants = $this->descendantScopeIds($scopeRows, $closingScopeId);
            $selected = [$closingScopeId, ...$descendants];
            // Keep this scope's join alive while cancelling any joins waiting on descendants.
            $filter = ' AND (scope_id IN (:scopes) OR waiting_scope_id IN (:descendants))';
            $parameters['scopes'] = $selected;
            $parameters['descendants'] = $descendants;
            $types = ['scopes' => ArrayParameterType::BINARY, 'descendants' => ArrayParameterType::BINARY];
        }
        $executions = $this->connection->fetchAllAssociative(
            'SELECT id, status FROM approval_flow_execution WHERE instance_id = :instance AND advanced = 0' . $filter . ' FOR UPDATE',
            $parameters,
            $types,
        );
        $ids = array_column($executions, 'id');
        if ($ids !== []) {
            $this->taskGroups->cancelOpenTasks($ids, $commandId, $reason, $context);
            foreach ($executions as $execution) {
                $updates = ['advanced' => true];
                if ($execution['status'] !== ApprovalNodeExecutionStatus::Completed->value) {
                    $updates['status'] = ApprovalNodeExecutionStatus::Cancelled->value;
                }
                // Committed opinions and node outcomes survive cancellation; only dispatch eligibility ends.
                $this->executions->updateExecution(Uuid::fromBytesToHex($execution['id']), $updates, $context);
            }
        }
        if ($selected !== []) {
            $pendingBranches = $this->connection->fetchFirstColumn(
                'SELECT id FROM approval_flow_execution_branch WHERE scope_id IN (:scopes) AND status = :status FOR UPDATE',
                ['scopes' => $selected, 'status' => ApprovalExecutionBranchStatus::Pending->value],
                ['scopes' => ArrayParameterType::BINARY],
            );
            if ($pendingBranches !== []) {
                $updates = array_map(static fn (string $id): array => ['id' => Uuid::fromBytesToHex($id), 'status' => ApprovalExecutionBranchStatus::Cancelled->value], $pendingBranches);
                $this->writeGuard->write($context, function (Context $writeContext) use ($updates): void {
                    $this->branches->update($updates, $writeContext);
                });
            }
            $updates = [];
            $selectedIds = array_fill_keys($selected, true);
            foreach ($scopeRows as $scope) {
                if ($scope['id'] !== $closingScopeId && isset($selectedIds[$scope['id']]) && $scope['status'] === ApprovalExecutionScopeStatus::Open->value) {
                    $updates[] = ['id' => Uuid::fromBytesToHex($scope['id']), 'status' => ApprovalExecutionScopeStatus::Cancelled->value];
                }
            }
            if ($updates !== []) {
                $this->writeGuard->write($context, function (Context $writeContext) use ($updates): void {
                    $this->scopes->update($updates, $writeContext);
                });
            }
        }
    }

    /**
     * @param list<array<string, mixed>> $scopeRows
     *
     * @return list<string> Binary scope UUIDs
     */
    private function descendantScopeIds(array $scopeRows, string $rootId): array
    {
        $children = [];
        foreach ($scopeRows as $scope) {
            if ($scope['parent_id'] !== null) {
                $children[$scope['parent_id']][] = $scope['id'];
            }
        }

        $queue = [$rootId];
        $visited = [$rootId => true];
        for ($index = 0; $index < \count($queue); ++$index) {
            foreach ($children[$queue[$index]] ?? [] as $childId) {
                if (!isset($visited[$childId])) {
                    $visited[$childId] = true;
                    $queue[] = $childId;
                }
            }
        }

        return \array_slice($queue, 1);
    }
}
