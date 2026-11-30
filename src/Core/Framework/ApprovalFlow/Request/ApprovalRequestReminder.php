<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Request;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\Api\Context\AdminApiSource;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskNotifier;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\Doctrine\RetryableTransaction;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
final class ApprovalRequestReminder
{
    private const COOLDOWN_SECONDS = 600;

    public function __construct(
        private readonly Connection $connection,
        private readonly ApprovalTaskNotifier $notifier,
    ) {
    }

    public function remind(string $requestId, Context $context): ApprovalReminderResult
    {
        $source = $context->getSource();
        if (!$source instanceof AdminApiSource || !$source->isDirectUser()) {
            throw ApprovalFlowException::requestActorRequired();
        }

        $id = Uuid::fromHexToBytes($requestId);

        return RetryableTransaction::transactional($this->connection, function () use ($requestId, $id, $source, $context): ApprovalReminderResult {
            // Serialize reminders with decisions and transfers before reading pending tasks.
            $instance = $this->connection->fetchAssociative(
                'SELECT id, status FROM approval_flow_instance
                 WHERE id = (SELECT instance_id FROM approval_flow_request WHERE id = :id AND initiator_id = :author)
                 FOR UPDATE',
                ['id' => $id, 'author' => Uuid::fromHexToBytes($source->getUserId())],
            );
            if ($instance === false) {
                throw ApprovalFlowException::requestNotFound($requestId);
            }
            if ($instance['status'] !== ApprovalInstanceStatus::Running->value) {
                return ApprovalReminderResult::NoPendingApprovers;
            }

            $elapsed = $this->connection->fetchOne(
                'SELECT TIMESTAMPDIFF(SECOND, last_reminded_at, UTC_TIMESTAMP(3)) FROM approval_flow_request WHERE id = :id FOR UPDATE',
                ['id' => $id],
            );
            if ($elapsed !== null && (int) $elapsed < self::COOLDOWN_SECONDS) {
                return ApprovalReminderResult::RecentlyReminded;
            }

            if ($this->notifier->remindPending(Uuid::fromBytesToHex($instance['id']), $context) === 0) {
                return ApprovalReminderResult::NoPendingApprovers;
            }

            $this->connection->executeStatement('UPDATE approval_flow_request SET last_reminded_at = UTC_TIMESTAMP(3) WHERE id = :id', ['id' => $id]);

            return ApprovalReminderResult::Sent;
        });
    }
}
