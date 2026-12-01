<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Command;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionState;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Event\ApprovalReturnTargetsEvent;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ReturnToApproval;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskCompletionReason;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskGroupWriter;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @phpstan-import-type Target from ApprovalReturnTargetsEvent
 *
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalSerialProgressionTest
 */
#[Package('framework')]
class ApprovalReturnStore
{
    public function __construct(
        private readonly Connection $connection,
        private readonly ApprovalExecutionStore $executions,
        private readonly ApprovalTaskGroupWriter $taskGroups,
    ) {
    }

    /**
     * @return list<Target>
     */
    public function returnTargets(string $instanceId, ApprovalExecutionState $source): array
    {
        // A return supersedes this lane's history from the selected target through the issuing execution.
        $rows = $this->connection->fetchAllAssociative(
            <<<'SQL'
                SELECT candidate.id, candidate.node_id, candidate.sequence
                FROM approval_flow_execution candidate
                WHERE candidate.instance_id = :instance AND candidate.scope_id <=> :scope AND candidate.branch_id <=> :branch
                  AND candidate.generation = :generation AND candidate.sequence < :sequence AND candidate.advanced = 1
                  AND candidate.status = :completed AND candidate.outcome = :approved AND candidate.approval_policy IS NOT NULL
                  AND NOT EXISTS (
                      SELECT 1
                      FROM approval_flow_execution returned
                      INNER JOIN approval_flow_execution target ON target.id = returned.return_target_id
                      WHERE returned.instance_id = candidate.instance_id AND returned.scope_id <=> candidate.scope_id
                        AND returned.branch_id <=> candidate.branch_id AND returned.generation = candidate.generation
                        AND candidate.sequence BETWEEN target.sequence AND returned.sequence
                      FOR UPDATE
                  )
                ORDER BY candidate.sequence DESC FOR UPDATE
                SQL,
            [
                'instance' => Uuid::fromHexToBytes($instanceId),
                'scope' => $source->scopeId === null ? null : Uuid::fromHexToBytes($source->scopeId),
                'branch' => $source->branchId === null ? null : Uuid::fromHexToBytes($source->branchId),
                'generation' => $source->generation,
                'sequence' => $source->sequence,
                'completed' => ApprovalNodeExecutionStatus::Completed->value,
                'approved' => ApprovalOutcome::Approved->value,
            ],
        );

        $targets = [];
        foreach ($rows as $row) {
            if ($row['node_id'] === $source->nodeId) {
                continue;
            }

            $targets[$row['node_id']] ??= [
                'executionId' => Uuid::fromBytesToHex($row['id']),
                'nodeId' => $row['node_id'],
                'sequence' => (int) $row['sequence'],
            ];
        }

        return array_values($targets);
    }

    public function returnToApproval(ApprovalExecutionCommandContext $command, ApprovalExecutionState $source, ReturnToApproval $return): void
    {
        $this->taskGroups->cancelOpenTasks(
            [Uuid::fromHexToBytes($source->id)],
            $command->commandId,
            ApprovalTaskCompletionReason::GROUP_RETURNED,
            $command->context,
            [$return->taskId => ApprovalTaskCompletionReason::RETURNED],
        );
        $this->executions->updateExecution($source->id, [
            'status' => ApprovalNodeExecutionStatus::Cancelled->value,
            'advanced' => true,
            'returnTargetId' => $return->targetExecutionId,
        ], $command->context);
        $executionId = $this->executions->createExecution($command->instanceId, $return->nodeId, null, $source->scopeId, $source->branchId, $source->generation, $command->context);
        $this->taskGroups->requestApproval($executionId, $return->tasks, $command->context);
    }
}
