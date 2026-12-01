<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ApprovalExecutionCommandContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceWriteGuard;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionCollection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskStatus;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * Progression reads use locking reads to see committed work even inside an older outer transaction snapshot.
 *
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalSerialProgressionTest
 */
#[Package('framework')]
class ApprovalExecutionStore
{
    /**
     * @param EntityRepository<ApprovalNodeExecutionCollection> $executions
     */
    public function __construct(
        private readonly Connection $connection,
        private readonly EntityRepository $executions,
        private readonly ApprovalInstanceWriteGuard $writeGuard,
        private readonly ApprovalExecutionScopeStore $scopeStore,
    ) {
    }

    public function nextReady(string $instanceId): ?ApprovalExecutionState
    {
        $id = $this->connection->fetchOne(
            'SELECT id FROM approval_flow_execution WHERE instance_id = :instance AND status = :ready AND advanced = 0 ORDER BY `sequence` LIMIT 1 FOR UPDATE',
            ['instance' => Uuid::fromHexToBytes($instanceId), 'ready' => ApprovalNodeExecutionStatus::Waiting->value],
        );

        return $id === false ? null : $this->execution($instanceId, Uuid::fromBytesToHex($id));
    }

    public function execution(string $instanceId, string $executionId): ApprovalExecutionState
    {
        $row = $this->connection->fetchAssociative('SELECT * FROM approval_flow_execution WHERE instance_id = :instance AND id = :id FOR UPDATE', ['instance' => Uuid::fromHexToBytes($instanceId), 'id' => Uuid::fromHexToBytes($executionId)]);
        if ($row === false) {
            throw ApprovalFlowException::executionNotFound($executionId, $instanceId);
        }
        // The DAL must also see this execution in the caller's snapshot before it can update it.
        if ($this->connection->getTransactionNestingLevel() > 1 && $this->connection->fetchOne('SELECT 1 FROM approval_flow_execution WHERE id = :id', ['id' => Uuid::fromHexToBytes($executionId)]) === false) {
            throw ApprovalFlowException::executionOutsideSnapshot($executionId);
        }

        return new ApprovalExecutionState(
            id: $executionId,
            nodeId: $row['node_id'],
            status: ApprovalNodeExecutionStatus::from($row['status']),
            scopeId: $row['scope_id'] === null ? null : Uuid::fromBytesToHex($row['scope_id']),
            branchId: $row['branch_id'] === null ? null : Uuid::fromBytesToHex($row['branch_id']),
            generation: (int) $row['generation'],
            advanced: (bool) $row['advanced'],
            sequence: (int) $row['sequence'],
            openedScopeId: $row['opened_scope_id'] === null ? null : Uuid::fromBytesToHex($row['opened_scope_id']),
            waitingScopeId: $row['waiting_scope_id'] === null ? null : Uuid::fromBytesToHex($row['waiting_scope_id']),
            outcome: $row['outcome'] === null ? null : ApprovalOutcome::from($row['outcome']),
            approvalPolicy: $row['approval_policy'],
            approvalPolicyVersion: $row['approval_policy_version'],
            timeoutMinutes: $row['timeout_minutes'] === null ? null : (int) $row['timeout_minutes'],
            timeoutPolicy: $row['timeout_policy'],
            remainingAssigneeBatches: $row['remaining_assignee_batches'] === null ? [] : json_decode($row['remaining_assignee_batches'], true, flags: \JSON_THROW_ON_ERROR),
        );
    }

    public function createExecution(string $instanceId, string $nodeId, ?string $connectionId, ?string $scopeId, ?string $branchId, int $generation, Context $context, ?string $waitingScopeId = null, ApprovalNodeExecutionStatus $status = ApprovalNodeExecutionStatus::Waiting): string
    {
        $tail = $this->connection->fetchOne('SELECT `sequence` FROM approval_flow_execution WHERE instance_id = :instance ORDER BY `sequence` DESC LIMIT 1 FOR UPDATE', ['instance' => Uuid::fromHexToBytes($instanceId)]);
        $id = Uuid::randomHex();
        $row = [
            'id' => $id, 'instanceId' => $instanceId, 'nodeId' => $nodeId, 'incomingConnectionId' => $connectionId,
            'scopeId' => $scopeId, 'branchId' => $branchId, 'generation' => $generation, 'waitingScopeId' => $waitingScopeId,
            'sequence' => $tail === false ? 1 : (int) $tail + 1, 'status' => $status->value, 'advanced' => false,
        ];
        $this->writeGuard->write($context, function (Context $writeContext) use ($row): void {
            $this->executions->create([$row], $writeContext);
        });

        return $id;
    }

    public function requireNotStarted(string $instanceId): void
    {
        $existing = $this->connection->fetchOne('SELECT id FROM approval_flow_execution WHERE instance_id = :instance LIMIT 1 FOR UPDATE', ['instance' => Uuid::fromHexToBytes($instanceId)]);
        if ($existing !== false) {
            throw ApprovalFlowException::startNodeAlreadyEntered($instanceId);
        }
    }

    public function completedApproval(string $instanceId, string $executionId): ApprovalExecutionState
    {
        $execution = $this->execution($instanceId, $executionId);
        if ($execution->status !== ApprovalNodeExecutionStatus::Completed || $execution->approvalPolicy === null || $execution->outcome === null || $execution->advanced) {
            throw ApprovalFlowException::invalidNodeProgression($executionId, 'An unadvanced completed approval group and its frozen outcome are required.');
        }
        $this->scopeStore->requireActive($instanceId, $execution);
        $unsettledTask = $this->connection->fetchOne(
            'SELECT id FROM approval_flow_task WHERE execution_id = :execution AND status IN (:pending, :blocked) LIMIT 1 FOR UPDATE',
            ['execution' => Uuid::fromHexToBytes($executionId), 'pending' => ApprovalTaskStatus::Pending->value, 'blocked' => ApprovalTaskStatus::Blocked->value],
        );
        if ($unsettledTask !== false) {
            throw ApprovalFlowException::invalidNodeProgression($executionId, 'Approval tasks are still pending.');
        }

        return $execution;
    }

    public function hasRejectedApproval(string $instanceId): bool
    {
        return $this->connection->fetchOne(
            'SELECT id FROM approval_flow_execution WHERE instance_id = :instance AND outcome = :rejected AND advanced = 0 LIMIT 1 FOR UPDATE',
            ['instance' => Uuid::fromHexToBytes($instanceId), 'rejected' => ApprovalOutcome::Rejected->value],
        ) !== false;
    }

    public function markAdvanced(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution): void
    {
        $this->updateExecution($execution->id, ['advanced' => true], $command->context);
    }

    public function completeExecution(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution): void
    {
        $this->updateExecution($execution->id, ['status' => ApprovalNodeExecutionStatus::Completed->value, 'advanced' => true], $command->context);
    }

    public function recordGraphOutcome(string $executionId, ApprovalOutcome $outcome, Context $context): void
    {
        $this->updateExecution($executionId, ['status' => ApprovalNodeExecutionStatus::Completed->value, 'advanced' => true, 'outcome' => $outcome->value], $context);
    }

    public function waitForArrival(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution): void
    {
        $this->updateExecution($execution->id, ['status' => ApprovalNodeExecutionStatus::AwaitingSignal->value], $command->context);
    }

    /**
     * @param array<string, mixed> $changes
     */
    public function updateExecution(string $id, array $changes, Context $context): void
    {
        $this->writeGuard->write($context, function (Context $writeContext) use ($id, $changes): void {
            $this->executions->update([['id' => $id, ...$changes]], $writeContext);
        });
    }
}
