<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Task;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\ApprovalTimeoutPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\OverdueApprovalTask;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityWriteResult;
use Shopwell\Core\Framework\DataAbstractionLayer\Event\EntityWrittenEvent;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Notification\NotificationService;
use Shopwell\Core\Framework\Uuid\Uuid;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * @internal
 */
#[Package('framework')]
class ApprovalTaskNotifier implements EventSubscriberInterface, ApprovalTimeoutPolicy
{
    public const TYPE = 'core:notify';

    public function __construct(
        private readonly Connection $connection,
        private readonly NotificationService $notifications,
    ) {
    }

    public static function getSubscribedEvents(): array
    {
        return [ApprovalTaskDefinition::ENTITY_NAME . '.written' => 'onTasksWritten'];
    }

    public function onTasksWritten(EntityWrittenEvent $event): void
    {
        $assigned = [];
        foreach ($event->getWriteResults() as $result) {
            if ($result->getOperation() === EntityWriteResult::OPERATION_INSERT) {
                $assigned[] = $result->getPrimaryKey();
            }
        }

        if ($assigned !== []) {
            $this->notify($assigned, 'info', 'sw-approval-flow.notification.assigned', $event->getContext());
        }
    }

    public function onTimeout(OverdueApprovalTask $task, Context $context): void
    {
        $this->notify([$task->id], 'warning', 'sw-approval-flow.notification.overdue', $context);
    }

    public function remindPending(string $instanceId, Context $context): int
    {
        $ids = $this->connection->fetchFirstColumn(
            'SELECT MIN(task.id) FROM approval_flow_task task
             INNER JOIN approval_flow_execution execution ON execution.id = task.execution_id
             WHERE execution.instance_id = :instance AND execution.status = :awaiting AND task.status = :pending
             GROUP BY task.assignee_id LOCK IN SHARE MODE',
            ['instance' => Uuid::fromHexToBytes($instanceId), 'awaiting' => ApprovalNodeExecutionStatus::AwaitingApproval->value, 'pending' => ApprovalTaskStatus::Pending->value],
        );

        return $ids === [] ? 0 : $this->notify(array_map(Uuid::fromBytesToHex(...), $ids), 'info', 'sw-approval-flow.notification.reminder', $context);
    }

    /**
     * @param list<string> $taskIds
     */
    private function notify(array $taskIds, string $status, string $message, Context $context): int
    {
        $tasks = $this->connection->fetchAllAssociative(
            <<<'SQL'
            SELECT task.id, task.assignee_id, request.id AS request_id,
                   JSON_UNQUOTE(JSON_EXTRACT(rel.graph_json, '$.meta.name')) AS title
            FROM approval_flow_task task
            INNER JOIN `user` assignee ON assignee.id = task.assignee_id AND assignee.active = 1
            INNER JOIN approval_flow_execution execution ON execution.id = task.execution_id
            INNER JOIN approval_flow_instance instance ON instance.id = execution.instance_id
            INNER JOIN approval_flow_release rel ON rel.id = instance.release_id
            LEFT JOIN approval_flow_request request ON request.instance_id = instance.id
            WHERE task.id IN (:ids) AND task.status = :pending
            LOCK IN SHARE MODE
            SQL,
            ['ids' => Uuid::fromHexToBytesList($taskIds), 'pending' => ApprovalTaskStatus::Pending->value],
            ['ids' => ArrayParameterType::BINARY],
        );

        foreach ($tasks as $task) {
            $actions = [];
            if ($task['request_id'] !== null) {
                $actions[] = [
                    'label' => $task['title'],
                    'route' => [
                        'name' => 'sw.approval.flow.detail',
                        'params' => ['id' => Uuid::fromBytesToHex($task['request_id']), 'taskId' => Uuid::fromBytesToHex($task['id'])],
                    ],
                ];
            }
            $this->notifications->createNotification([
                'id' => Uuid::randomHex(),
                'status' => $status,
                'message' => $message,
                'recipientUserId' => Uuid::fromBytesToHex($task['assignee_id']),
                'requiredPrivileges' => ['approval_flow:access', ApprovalInstanceService::DECIDE_PRIVILEGE],
                'actions' => $actions,
            ], $context);
        }

        return \count($tasks);
    }
}
