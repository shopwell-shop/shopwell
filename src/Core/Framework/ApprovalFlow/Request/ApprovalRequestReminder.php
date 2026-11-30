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
    private const COOLDOWN = 'PT10M';

    public function __construct(
        private readonly Connection $connection,
        private readonly ApprovalTaskNotifier $notifier,
    ) {
    }

    public static function nextReminderAt(\DateTimeInterface $lastRemindedAt): \DateTimeImmutable
    {
        return \DateTimeImmutable::createFromInterface($lastRemindedAt)->add(new \DateInterval(self::COOLDOWN));
    }

    public function remind(string $requestId, Context $context): ApprovalReminderReceipt
    {
        $source = $context->getSource();
        if (!$source instanceof AdminApiSource || !$source->isDirectUser()) {
            throw ApprovalFlowException::requestActorRequired();
        }

        $id = Uuid::fromHexToBytes($requestId);

        return RetryableTransaction::transactional($this->connection, function () use ($requestId, $id, $source, $context): ApprovalReminderReceipt {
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
                return new ApprovalReminderReceipt(ApprovalReminderResult::NoPendingApprovers);
            }

            $timing = $this->connection->fetchAssociative(
                'SELECT last_reminded_at, UTC_TIMESTAMP(3) AS current_time_utc FROM approval_flow_request WHERE id = :id FOR UPDATE',
                ['id' => $id],
            );
            \assert($timing !== false);
            $utc = new \DateTimeZone('UTC');
            $now = new \DateTimeImmutable($timing['current_time_utc'], $utc);
            if ($timing['last_reminded_at'] !== null) {
                $next = self::nextReminderAt(new \DateTimeImmutable($timing['last_reminded_at'], $utc));
                if ($now < $next) {
                    return new ApprovalReminderReceipt(ApprovalReminderResult::RecentlyReminded, $next);
                }
            }

            if ($this->notifier->remindPending(Uuid::fromBytesToHex($instance['id']), $context) === 0) {
                return new ApprovalReminderReceipt(ApprovalReminderResult::NoPendingApprovers);
            }

            $this->connection->executeStatement('UPDATE approval_flow_request SET last_reminded_at = :now WHERE id = :id', ['now' => $timing['current_time_utc'], 'id' => $id]);

            return new ApprovalReminderReceipt(ApprovalReminderResult::Sent, self::nextReminderAt($now));
        });
    }
}
