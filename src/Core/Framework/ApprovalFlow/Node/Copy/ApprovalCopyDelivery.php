<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Copy;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Event\ApprovalNodeEnteredEvent;
use Shopwell\Core\Framework\ApprovalFlow\Query\Participant\ApprovalParticipantAccess;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsFilter;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Notification\NotificationService;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\System\User\UserCollection;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * @internal
 */
#[Package('framework')]
class ApprovalCopyDelivery implements EventSubscriberInterface
{
    public const VIEW = 'copied';

    /**
     * @param EntityRepository<UserCollection> $users
     */
    public function __construct(
        private readonly ApprovalParticipantAccess $access,
        private readonly EntityRepository $users,
        private readonly NotificationService $notifications,
        private readonly Connection $connection,
    ) {
    }

    public static function getSubscribedEvents(): array
    {
        return [ApprovalNodeEnteredEvent::class => 'onNodeEntered'];
    }

    public function onNodeEntered(ApprovalNodeEnteredEvent $event): void
    {
        if ($event->type !== CopyNodeConfiguration::TYPE || $event->version !== CopyNodeConfiguration::VERSION) {
            return;
        }

        /** @var object{recipientIds: non-empty-list<string>} $configuration */
        $configuration = json_decode($event->configurationJson, flags: \JSON_THROW_ON_ERROR);
        $context = $event->getContext();
        $criteria = (new Criteria($configuration->recipientIds))->addFilter(new EqualsFilter('active', true));
        $recipients = $this->users->searchIds($criteria, $context)->getIds();
        if ($recipients === []) {
            return;
        }

        $this->access->grant($event, self::VIEW, $recipients);

        $request = $this->connection->fetchAssociative(
            <<<'SQL'
                SELECT request.id, JSON_UNQUOTE(JSON_EXTRACT(rel.graph_json, '$.meta.name')) AS title
                FROM approval_flow_request request
                INNER JOIN approval_flow_instance instance ON instance.id = request.instance_id
                INNER JOIN approval_flow_release rel ON rel.id = instance.release_id
                WHERE request.instance_id = :instance
                SQL,
            ['instance' => Uuid::fromHexToBytes($event->instanceId)],
        );
        $actions = $request === false ? [] : [[
            'label' => $request['title'],
            'route' => ['name' => 'sw.approval.flow.detail', 'params' => ['id' => Uuid::fromBytesToHex($request['id'])]],
        ]];
        foreach ($recipients as $recipientId) {
            $this->notifications->createNotification([
                'id' => Uuid::randomHex(),
                'status' => 'info',
                'message' => 'sw-approval-flow.notification.copied',
                'recipientUserId' => $recipientId,
                'requiredPrivileges' => ['approval_flow:access'],
                'actions' => $actions,
            ], $context);
        }
    }
}
