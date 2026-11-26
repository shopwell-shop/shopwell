<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout;

use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Notification\NotificationService;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
class NotifyApprovalAssignee implements ApprovalTimeoutPolicy
{
    public const TYPE = 'core:notify';

    public function __construct(private readonly NotificationService $notifications)
    {
    }

    public function onTimeout(OverdueApprovalTask $task, Context $context): void
    {
        $this->notifications->createNotification([
            'id' => Uuid::randomHex(),
            'status' => 'warning',
            'message' => 'sw-approval-flow.notification.overdue',
            'recipientUserId' => $task->assigneeId,
            'requiredPrivileges' => ['approval_flow:access', 'approval_flow_task:decide'],
        ], $context);
    }
}
