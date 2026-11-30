<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Result;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\DataAbstractionLayer\Event\EntityWrittenEvent;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Notification\NotificationService;
use Shopwell\Core\Framework\Uuid\Uuid;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * @internal
 */
#[Package('framework')]
class ApprovalResultNotifier implements EventSubscriberInterface
{
    public function __construct(
        private readonly Connection $connection,
        private readonly NotificationService $notifications,
    ) {
    }

    public static function getSubscribedEvents(): array
    {
        return [ApprovalResultDefinition::ENTITY_NAME . '.written' => 'onResultsRecorded'];
    }

    public function onResultsRecorded(EntityWrittenEvent $event): void
    {
        // Results are insert-only. Notification and result share the finishing command's transaction.
        $requests = $this->connection->fetchAllAssociative(
            <<<'SQL'
            SELECT request.id, request.initiator_id, result.outcome,
                   JSON_UNQUOTE(JSON_EXTRACT(rel.graph_json, '$.meta.name')) AS title
            FROM approval_flow_result result
            INNER JOIN approval_flow_request request ON request.instance_id = result.instance_id
            INNER JOIN approval_flow_release rel ON rel.id = result.release_id
            INNER JOIN `user` initiator ON initiator.id = request.initiator_id AND initiator.active = 1
            WHERE result.id IN (:ids)
            LOCK IN SHARE MODE
            SQL,
            ['ids' => Uuid::fromHexToBytesList($event->getIds())],
            ['ids' => ArrayParameterType::BINARY],
        );

        foreach ($requests as $request) {
            $outcome = ApprovalOutcome::from($request['outcome']);
            $this->notifications->createNotification([
                'id' => Uuid::randomHex(),
                'status' => match ($outcome) {
                    ApprovalOutcome::Approved => 'info',
                    ApprovalOutcome::Rejected => 'warning',
                },
                'message' => 'sw-approval-flow.notification.' . $outcome->value,
                'recipientUserId' => Uuid::fromBytesToHex($request['initiator_id']),
                'requiredPrivileges' => ['approval_flow:access'],
                'actions' => [[
                    'label' => $request['title'],
                    'route' => ['name' => 'sw.approval.flow.detail', 'params' => ['id' => Uuid::fromBytesToHex($request['id'])]],
                ]],
            ], $event->getContext());
        }
    }
}
