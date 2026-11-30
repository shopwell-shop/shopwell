<?php declare(strict_types=1);

namespace Shopwell\Core\System\Payment\Transfer\Approval;

use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Notification\NotificationService;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferEntity;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferStates;
use Shopwell\Core\System\StateMachine\Event\StateMachineTransitionEvent;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * @internal
 */
#[Package('framework')]
class PaymentTransferFailureSubscriber implements EventSubscriberInterface
{
    public function __construct(
        private readonly PaymentTransferApprovalRequestStore $requests,
        private readonly NotificationService $notifications,
    ) {
    }

    public static function getSubscribedEvents(): array
    {
        return [StateMachineTransitionEvent::class => 'onStateTransition'];
    }

    public function onStateTransition(StateMachineTransitionEvent $event): void
    {
        if ($event->getEntityName() !== PaymentTransferEntity::ENTITY_NAME || $event->getToPlace()->getTechnicalName() !== PaymentTransferStates::STATE_FAILED) {
            return;
        }

        $transferId = $event->getEntityId();
        $applicant = $this->requests->findPayoutApplicant($transferId);
        if ($applicant === null) {
            return;
        }

        $this->notifications->createNotification([
            'id' => Uuid::randomHex(),
            'status' => 'warning',
            'message' => 'sw-finance.transfer.notification.payoutFailed',
            'recipientUserId' => $applicant['initiatorId'],
            'requiredPrivileges' => ['payment_transfer:read'],
            'actions' => [[
                'label' => $applicant['transferNo'],
                'route' => ['name' => 'sw.finance.transferDetail', 'params' => ['id' => $transferId]],
            ]],
        ], $event->getContext());
    }
}
