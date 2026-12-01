<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout;

use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;
use Psr\Log\LoggerInterface;
use Shopwell\Core\Defaults;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalReleaseLoader;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceWriteGuard;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskCollection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskStatus;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\Doctrine\RetryableTransaction;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;
use Symfony\Component\DependencyInjection\ServiceLocator;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\System\Payment\Transfer\PaymentTransferApprovalExecutionTest
 */
#[Package('framework')]
class ApprovalTaskTimeoutRunner
{
    private const BATCH_SIZE = 100;

    /**
     * @param EntityRepository<ApprovalTaskCollection> $tasks
     * @param ServiceLocator<ApprovalTimeoutPolicy> $policies
     */
    public function __construct(
        private readonly Connection $connection,
        private readonly EntityRepository $tasks,
        private readonly ApprovalInstanceWriteGuard $writeGuard,
        private readonly ApprovalExecutionScopeStore $scopes,
        private readonly ApprovalReleaseLoader $releases,
        private readonly ServiceLocator $policies,
        private readonly ClockInterface $clock,
        private readonly LoggerInterface $logger,
    ) {
    }

    public function run(): void
    {
        $now = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format(Defaults::STORAGE_DATE_TIME_FORMAT);
        $context = Context::createCLIContext();
        $after = null;
        do {
            $cursorFilter = $after === null ? '' : ' AND (task.due_at > :afterDue OR (task.due_at = :afterDue AND task.id > :afterId))';
            $candidates = $this->connection->fetchAllAssociative(
                'SELECT task.id, task.due_at, execution.instance_id FROM approval_flow_task task
                 INNER JOIN approval_flow_execution execution ON execution.id = task.execution_id
                 INNER JOIN approval_flow_instance instance ON instance.id = execution.instance_id
                 INNER JOIN `user` assignee ON assignee.id = task.assignee_id AND assignee.active = 1
                 WHERE task.status = :pending AND task.timeout_handled_at IS NULL AND task.due_at <= :now
                   AND instance.status = :running AND execution.status = :awaiting AND execution.timeout_policy IS NOT NULL'
                    . $cursorFilter . ' ORDER BY task.due_at, task.id LIMIT ' . self::BATCH_SIZE,
                $this->parameters($now) + ($after ?? []),
            );
            foreach ($candidates as $candidate) {
                $after = ['afterDue' => $candidate['due_at'], 'afterId' => $candidate['id']];
                try {
                    $this->handle($candidate['instance_id'], $candidate['id'], $now, $context);
                } catch (\Throwable $exception) {
                    $this->logger->error('Approval timeout handling failed.', [
                        'taskId' => Uuid::fromBytesToHex($candidate['id']),
                        'exception' => $exception,
                    ]);
                }
            }
        } while (\count($candidates) === self::BATCH_SIZE);
    }

    private function handle(string $instanceId, string $taskId, string $now, Context $context): void
    {
        RetryableTransaction::transactional($this->connection, function () use ($instanceId, $taskId, $now, $context): void {
            // Take the same instance lock first as a decision, transfer or withdrawal.
            $rootReleaseId = $this->connection->fetchOne(
                'SELECT release_id FROM approval_flow_instance WHERE id = :id AND status = :running FOR UPDATE',
                ['id' => $instanceId, 'running' => ApprovalInstanceStatus::Running->value],
            );
            if ($rootReleaseId === false) {
                return;
            }

            $task = $this->connection->fetchAssociative(
                'SELECT task.assignee_id, task.execution_id, execution.scope_id, execution.timeout_policy
                 FROM approval_flow_task task
                 INNER JOIN approval_flow_execution execution ON execution.id = task.execution_id
                 INNER JOIN `user` assignee ON assignee.id = task.assignee_id AND assignee.active = 1
                 WHERE task.id = :task AND execution.instance_id = :instance AND task.status = :pending
                   AND task.due_at <= :now AND task.timeout_handled_at IS NULL
                   AND execution.status = :awaiting AND execution.timeout_policy IS NOT NULL FOR UPDATE',
                ['task' => $taskId, 'instance' => $instanceId, 'pending' => ApprovalTaskStatus::Pending->value, 'now' => $now, 'awaiting' => ApprovalNodeExecutionStatus::AwaitingApproval->value],
            );
            if ($task === false) {
                return;
            }

            $overdue = new OverdueApprovalTask(
                Uuid::fromBytesToHex($taskId),
                Uuid::fromBytesToHex($instanceId),
                Uuid::fromBytesToHex($task['execution_id']),
                Uuid::fromBytesToHex($task['assignee_id']),
            );
            $releaseId = $this->scopes->releaseId(
                $overdue->instanceId,
                $task['scope_id'] === null ? null : Uuid::fromBytesToHex($task['scope_id']),
                Uuid::fromBytesToHex($rootReleaseId),
            );
            $this->releases->load($releaseId);
            $this->policies->get($task['timeout_policy'])->onTimeout($overdue, $context);
            $this->writeGuard->write($context, function (Context $writeContext) use ($overdue, $now): void {
                $this->tasks->update([['id' => $overdue->id, 'timeoutHandledAt' => $now]], $writeContext);
            });
        });
    }

    /**
     * @return array{now: string, pending: string, running: string, awaiting: string}
     */
    private function parameters(string $now): array
    {
        return [
            'now' => $now,
            'pending' => ApprovalTaskStatus::Pending->value,
            'running' => ApprovalInstanceStatus::Running->value,
            'awaiting' => ApprovalNodeExecutionStatus::AwaitingApproval->value,
        ];
    }
}
