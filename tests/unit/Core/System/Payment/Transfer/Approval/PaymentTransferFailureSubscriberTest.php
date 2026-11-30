<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\System\Payment\Transfer\Approval;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Notification\NotificationService;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalRequestStore;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferFailureSubscriber;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferEntity;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferStates;
use Shopwell\Core\System\StateMachine\Aggregation\StateMachineState\StateMachineStateEntity;
use Shopwell\Core\System\StateMachine\Event\StateMachineTransitionEvent;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(PaymentTransferFailureSubscriber::class)]
class PaymentTransferFailureSubscriberTest extends TestCase
{
    /**
     * @return iterable<string, array{string, string}>
     */
    public static function unrelatedTransitions(): iterable
    {
        yield 'successful transfer' => [PaymentTransferEntity::ENTITY_NAME, PaymentTransferStates::STATE_SUCCEEDED];
        yield 'failed payment order' => ['payment_order', PaymentTransferStates::STATE_FAILED];
    }

    #[DataProvider('unrelatedTransitions')]
    public function testOnlyTransferFailuresLookUpAnApplicant(string $entity, string $state): void
    {
        $requests = static::createMock(PaymentTransferApprovalRequestStore::class);
        $requests->expects($this->never())->method('findPayoutApplicant');
        $notifications = static::createMock(NotificationService::class);
        $notifications->expects($this->never())->method('createNotification');
        $destination = new StateMachineStateEntity();
        $destination->setTechnicalName($state);
        $event = new StateMachineTransitionEvent($entity, Uuid::randomHex(), new StateMachineStateEntity(), $destination, Context::createDefaultContext());

        (new PaymentTransferFailureSubscriber($requests, $notifications))->onStateTransition($event);
    }
}
