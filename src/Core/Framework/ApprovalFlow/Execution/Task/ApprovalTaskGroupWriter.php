<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Task;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionState;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ApprovalExecutionCommandContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceWriteGuard;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CreateApprovalTasks;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalTimeout;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalSerialProgressionTest
 */
#[Package('framework')]
class ApprovalTaskGroupWriter
{
    /**
     * @param EntityRepository<ApprovalTaskCollection> $tasks
     */
    public function __construct(
        private readonly Connection $connection,
        private readonly EntityRepository $tasks,
        private readonly ApprovalExecutionStore $executions,
        private readonly ApprovalInstanceWriteGuard $writeGuard,
        private readonly ClockInterface $clock,
    ) {
    }

    public function open(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution, CreateApprovalTasks $tasks): void
    {
        $this->requestApproval($execution->id, $tasks, $command->context);
    }

    public function requestApproval(string $executionId, CreateApprovalTasks $plan, Context $context): void
    {
        $this->createTasks($executionId, $plan->initialAssigneeIds, $plan->timeout, $context);
        $this->executions->updateExecution($executionId, [
            'status' => ApprovalNodeExecutionStatus::AwaitingApproval->value,
            'approvalPolicy' => $plan->policy,
            'approvalPolicyVersion' => $plan->policyVersion,
            'remainingAssigneeBatches' => $plan->remainingAssigneeBatches,
            'timeoutMinutes' => $plan->timeout?->minutes,
            'timeoutPolicy' => $plan->timeout?->policy,
        ], $context);
    }

    public function activateNextApprovalBatch(ApprovalExecutionState $execution, Context $context): void
    {
        $remaining = $execution->remainingAssigneeBatches;
        $assignees = array_shift($remaining);
        if ($assignees === null) {
            return;
        }
        $this->createTasks($execution->id, $assignees, $execution->timeout(), $context);
        $this->executions->updateExecution($execution->id, ['remainingAssigneeBatches' => $remaining], $context);
    }

    /**
     * @param list<string> $executionIds Binary execution UUIDs
     * @param array<string, string> $taskReasons
     */
    public function cancelOpenTasks(array $executionIds, string $commandId, string $reason, Context $context, array $taskReasons = []): void
    {
        $taskRows = $this->connection->fetchFirstColumn(
            'SELECT id FROM approval_flow_task WHERE execution_id IN (:executions) AND status IN (:pending, :blocked) FOR UPDATE',
            ['executions' => $executionIds, 'pending' => ApprovalTaskStatus::Pending->value, 'blocked' => ApprovalTaskStatus::Blocked->value],
            ['executions' => ArrayParameterType::BINARY],
        );
        if ($taskRows === []) {
            return;
        }

        $updates = [];
        foreach ($taskRows as $row) {
            $id = Uuid::fromBytesToHex($row);
            $updates[] = [
                'id' => $id,
                'status' => ApprovalTaskStatus::Cancelled->value,
                'completionCommandId' => $commandId,
                'completionReason' => $taskReasons[$id] ?? $reason,
            ];
        }
        $this->writeGuard->write($context, function (Context $writeContext) use ($updates): void {
            $this->tasks->update($updates, $writeContext);
        });
    }

    /**
     * @param non-empty-list<string> $assigneeIds
     */
    private function createTasks(string $executionId, array $assigneeIds, ?ApprovalTimeout $timeout, Context $context): void
    {
        $tasks = [];
        $dueAt = $timeout?->dueAt($this->clock->now());
        foreach ($assigneeIds as $assigneeId) {
            $tasks[] = [
                'id' => Uuid::randomHex(),
                'executionId' => $executionId,
                'assigneeId' => $assigneeId,
                'status' => ApprovalTaskStatus::Pending->value,
                'dueAt' => $dueAt,
            ];
        }
        $this->writeGuard->write($context, function (Context $writeContext) use ($tasks): void {
            $this->tasks->create($tasks, $writeContext);
        });
    }
}
