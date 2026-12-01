<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Instance;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionState;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ApprovalExecutionCommandContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CompleteInstance;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskStatus;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalCompletionTest
 */
#[Package('framework')]
class ApprovalInstanceCompletion
{
    public function __construct(
        private readonly Connection $connection,
        private readonly ApprovalExecutionStore $executions,
    ) {
    }

    public function complete(ApprovalExecutionCommandContext $command, ApprovalExecutionState $execution, CompleteInstance $step): ApprovalOutcome
    {
        $instanceId = Uuid::fromHexToBytes($command->instanceId);
        $unsettled = $this->connection->fetchOne(
            <<<'SQL'
                SELECT id FROM approval_flow_execution
                WHERE instance_id = :instance AND id <> :execution
                  AND (advanced = 0 OR status NOT IN (:completed, :cancelled))
                LIMIT 1 FOR UPDATE
                SQL,
            [
                'instance' => $instanceId,
                'execution' => Uuid::fromHexToBytes($execution->id),
                'completed' => ApprovalNodeExecutionStatus::Completed->value,
                'cancelled' => ApprovalNodeExecutionStatus::Cancelled->value,
            ],
        );
        $openScope = $this->connection->fetchOne(
            'SELECT id FROM approval_flow_execution_scope WHERE instance_id = :instance AND status = :status LIMIT 1 FOR UPDATE',
            ['instance' => $instanceId, 'status' => ApprovalExecutionScopeStatus::Open->value],
        );
        if ($unsettled !== false || $openScope !== false) {
            throw ApprovalFlowException::invalidNodeProgression($execution->id, 'Other node executions are still active.');
        }

        $pending = $this->connection->fetchOne(
            <<<'SQL'
                SELECT task.id FROM approval_flow_task task
                INNER JOIN approval_flow_execution e ON e.id = task.execution_id
                WHERE e.instance_id = :instance AND task.status IN (:pending, :blocked)
                LIMIT 1 FOR UPDATE
                SQL,
            ['instance' => $instanceId, 'pending' => ApprovalTaskStatus::Pending->value, 'blocked' => ApprovalTaskStatus::Blocked->value],
        );
        if ($pending !== false) {
            throw ApprovalFlowException::invalidNodeProgression($execution->id, 'Approval tasks are still pending.');
        }

        $this->executions->recordGraphOutcome($execution->id, $step->outcome, $command->context);

        return $step->outcome;
    }
}
