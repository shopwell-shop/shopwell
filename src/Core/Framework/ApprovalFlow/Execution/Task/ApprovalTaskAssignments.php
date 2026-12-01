<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Task;

use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionState;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceWriteGuard;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * Assigns or replaces tasks within the same execution under the instance command lock.
 *
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Api\ApprovalTaskControllerTest
 */
#[Package('framework')]
class ApprovalTaskAssignments
{
    private const ELIGIBLE_USERS = <<<'SQL'
        FROM `user` u
        INNER JOIN approval_flow_execution execution ON execution.id = :execution
        WHERE u.active = 1
          AND (u.admin = 1 OR EXISTS (
              SELECT 1
              FROM acl_user_role membership
              INNER JOIN acl_role acl ON acl.id = membership.acl_role_id
              WHERE membership.user_id = u.id
              GROUP BY membership.user_id
              HAVING MAX(JSON_CONTAINS(acl.privileges, JSON_QUOTE(:view))) = 1
                 AND MAX(JSON_CONTAINS(acl.privileges, JSON_QUOTE(:decide))) = 1
          ))
          AND JSON_SEARCH(execution.remaining_assignee_batches, 'one', LOWER(HEX(u.id))) IS NULL
          AND NOT EXISTS (
              SELECT 1 FROM approval_flow_task task
              WHERE task.execution_id = execution.id AND task.assignee_id = u.id
                AND NOT (task.completion_reason <=> :transferred)
          )
        SQL;

    /**
     * @param EntityRepository<ApprovalTaskCollection> $tasks
     */
    public function __construct(
        private readonly Connection $connection,
        private readonly ApprovalTaskDecisionStore $decisions,
        private readonly EntityRepository $tasks,
        private readonly ApprovalInstanceWriteGuard $writeGuard,
        private readonly ClockInterface $clock,
    ) {
    }

    /**
     * @return list<array{id: string, name: string, username: string}>
     */
    public function candidates(string $instanceId, string $taskId, string $term): array
    {
        $execution = $this->decisions->pendingTask($instanceId, $taskId)['execution'];
        $rows = $this->connection->fetchAllAssociative(
            'SELECT u.id, u.name, u.username ' . self::ELIGIBLE_USERS . '
            AND (LOCATE(:term, u.name) > 0 OR LOCATE(:term, u.username) > 0)
            ORDER BY u.name, u.username LIMIT 20',
            [...$this->parameters($execution->id), 'term' => $term],
        );

        return array_map(static fn (array $row): array => [
            'id' => Uuid::fromBytesToHex($row['id']),
            'name' => $row['name'],
            'username' => $row['username'],
        ], $rows);
    }

    public function transfer(string $instanceId, string $taskId, string $commandId, string $assigneeId, Context $context): void
    {
        $task = $this->decisions->pendingTask($instanceId, $taskId);
        $executionId = $task['execution']->id;
        if (!$this->isEligible($executionId, $assigneeId)) {
            throw ApprovalFlowException::transferAssigneeUnavailable($assigneeId);
        }

        $this->writeGuard->write($context, function (Context $writeContext) use ($taskId, $commandId): void {
            $this->tasks->update([[
                'id' => $taskId,
                'status' => ApprovalTaskStatus::Cancelled->value,
                'completionCommandId' => $commandId,
                'completionReason' => ApprovalTaskCompletionReason::TRANSFERRED,
            ]], $writeContext);
        });
        $this->writeGuard->write($context, function (Context $writeContext) use ($executionId, $assigneeId, $taskId, $task): void {
            $this->tasks->create([[
                'id' => Uuid::randomHex(),
                'executionId' => $executionId,
                'assigneeId' => $assigneeId,
                'replacesTaskId' => $taskId,
                'blockedTaskId' => $task['blockedTaskId'],
                'afterTaskId' => $task['afterTaskId'],
                'dueAt' => $task['execution']->timeout()?->dueAt($this->clock->now()),
                'status' => ApprovalTaskStatus::Pending->value,
            ]], $writeContext);
        });
    }

    public function addSign(string $instanceId, string $taskId, string $commandId, string $assigneeId, Context $context): void
    {
        $execution = $this->decisions->pendingPrimaryExecution($instanceId, $taskId);
        if (!$this->isEligible($execution->id, $assigneeId)) {
            throw ApprovalFlowException::addSignAssigneeUnavailable($assigneeId);
        }

        $this->writeGuard->write($context, function (Context $writeContext) use ($taskId): void {
            $this->tasks->update([['id' => $taskId, 'status' => ApprovalTaskStatus::Blocked->value]], $writeContext);
        });
        $this->createAddedTask($execution, $assigneeId, $commandId, $context, blockedTaskId: $taskId);
    }

    public function approveAndAddSign(string $instanceId, string $taskId, string $commandId, string $assigneeId, Context $context): void
    {
        $execution = $this->decisions->pendingPrimaryExecution($instanceId, $taskId);
        if (!$this->isEligible($execution->id, $assigneeId)) {
            throw ApprovalFlowException::addSignAssigneeUnavailable($assigneeId);
        }

        $this->createAddedTask($execution, $assigneeId, $commandId, $context, afterTaskId: $taskId);
        $this->decisions->decide($instanceId, $taskId, $commandId, ApprovalOutcome::Approved, $context);
    }

    private function createAddedTask(ApprovalExecutionState $execution, string $assigneeId, string $commandId, Context $context, ?string $blockedTaskId = null, ?string $afterTaskId = null): void
    {
        $this->writeGuard->write($context, function (Context $writeContext) use ($execution, $assigneeId, $commandId, $blockedTaskId, $afterTaskId): void {
            $this->tasks->create([[
                'id' => Uuid::randomHex(),
                'executionId' => $execution->id,
                'assigneeId' => $assigneeId,
                'dueAt' => $execution->timeout()?->dueAt($this->clock->now()),
                'blockedTaskId' => $blockedTaskId,
                'afterTaskId' => $afterTaskId,
                'addedByCommandId' => $commandId,
                'status' => ApprovalTaskStatus::Pending->value,
            ]], $writeContext);
        });
    }

    private function isEligible(string $executionId, string $assigneeId): bool
    {
        return $this->connection->fetchOne(
            'SELECT u.id ' . self::ELIGIBLE_USERS . ' AND u.id = :assignee LOCK IN SHARE MODE',
            [...$this->parameters($executionId), 'assignee' => Uuid::fromHexToBytes($assigneeId)],
        ) !== false;
    }

    /**
     * @return array{execution: string, transferred: string, view: string, decide: string}
     */
    private function parameters(string $executionId): array
    {
        return [
            'execution' => Uuid::fromHexToBytes($executionId),
            'transferred' => ApprovalTaskCompletionReason::TRANSFERRED,
            'view' => 'approval_flow:access',
            'decide' => ApprovalInstanceService::DECIDE_PRIVILEGE,
        ];
    }
}
