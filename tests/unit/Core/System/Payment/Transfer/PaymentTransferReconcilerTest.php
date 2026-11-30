<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\System\Payment\Transfer;

use Payum\Core\GatewayInterface;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\EntitySearchResult;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\AndFilter;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsAnyFilter;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsFilter;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\OrFilter;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\RangeFilter;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Sorting\FieldSorting;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\System\Payment\App\PaymentAppEntity;
use Shopwell\Core\System\Payment\App\PaymentCredentialCipher;
use Shopwell\Core\System\Payment\Exception\PaymentProviderException;
use Shopwell\Core\System\Payment\Gateway\PaymentGatewayFactory;
use Shopwell\Core\System\Payment\Gateway\PaymentGatewayModel;
use Shopwell\Core\System\Payment\Gateway\Request\PaymentTransferQuery;
use Shopwell\Core\System\Payment\Gateway\Request\TransferQueryResult;
use Shopwell\Core\System\Payment\Gateway\Request\TransferResult;
use Shopwell\Core\System\Payment\Notification\PaymentNotificationExtractorInterface;
use Shopwell\Core\System\Payment\PaymentException;
use Shopwell\Core\System\Payment\Product\PaymentInteraction;
use Shopwell\Core\System\Payment\Product\PaymentProduct;
use Shopwell\Core\System\Payment\Product\PaymentProductRegistry;
use Shopwell\Core\System\Payment\Provider\Capability\PaymentCapability;
use Shopwell\Core\System\Payment\Provider\Config\PaymentConfigResolver;
use Shopwell\Core\System\Payment\Provider\PaymentProvider;
use Shopwell\Core\System\Payment\Provider\PaymentProviderRegistry;
use Shopwell\Core\System\Payment\Provider\Transfer\PaymentTransferRules;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferCollection;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferEntity;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferRecipientCollection;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferRecipientEntity;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferRecipientService;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferReconciler;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferResultBooker;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferService;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferStateHandler;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferStates;
use Shopwell\Core\System\StateMachine\Aggregation\StateMachineState\StateMachineStateCollection;
use Shopwell\Core\System\StateMachine\Aggregation\StateMachineState\StateMachineStateEntity;
use Shopwell\Core\System\StateMachine\Loader\InitialStateIdLoader;
use Shopwell\Core\System\StateMachine\StateMachineRegistry;
use Shopwell\Core\System\StateMachine\Transition;
use Shopwell\Core\Test\Stub\DataAbstractionLayer\StaticEntityRepository;
use Shopwell\Tests\Unit\Core\System\Payment\Account\_fixtures\PaymentAccountLockStub;
use Shopwell\Tests\Unit\Core\System\Payment\NumberRangeFixture;
use Shopwell\Tests\Unit\Core\System\Payment\Provider\Fixtures\PlatformProviders;
use Shopwell\Tests\Unit\Core\System\Payment\Transfer\_fixtures\PaymentTransferReconcilerFixture;
use Symfony\Component\Clock\MockClock;

/**
 * What a query answer means for the state of the transfer, depending on where the transfer already is.
 *
 * The path is state-aware because the same answer means a different transition from a different
 * origin - and because a step the current state does not allow would be an illegal transition instead
 * of a correction.
 *
 * @internal
 */
#[Package('framework')]
#[CoversClass(PaymentTransferReconciler::class)]
class PaymentTransferReconcilerTest extends TestCase
{
    private const SECRET = 'unit-test-application-secret';

    private const NOW = '2026-10-18T09:00:00+00:00';

    /**
     * What alipay declares for its payouts: it pays out and it answers what became of a payout.
     */
    private const TRANSFER_CAPABILITIES = [
        PaymentCapability::CAPTURE,
        PaymentCapability::TRANSFER,
        PaymentCapability::TRANSFER_QUERY,
    ];

    /**
     * A transfer that was only submitted has to reach `processing` by a real transition first: the
     * machine has no `submitted -> succeeded` edge to lean on.
     */
    public function testASucceededAnswerFromSubmittedProcessesFirst(): void
    {
        static::assertSame(
            [PaymentTransferResultBooker::STEP_PROCESS, PaymentTransferResultBooker::STEP_SUCCEED],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_SUCCEEDED),
                PaymentTransferStates::STATE_SUBMITTED
            )
        );
    }

    /**
     * Wechat answers `SUCCESS` for a transfer the shopper has accepted - `process` exists from
     * `awaiting_user_confirm` as well, so the same two steps are the legal path.
     */
    public function testASucceededAnswerFromAwaitingConfirmProcessesFirst(): void
    {
        static::assertSame(
            [PaymentTransferResultBooker::STEP_PROCESS, PaymentTransferResultBooker::STEP_SUCCEED],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_SUCCEEDED),
                PaymentTransferStates::STATE_AWAITING_USER_CONFIRM
            )
        );
    }

    /**
     * Already observed as processing - `process` would be an illegal transition.
     */
    public function testASucceededAnswerFromProcessingOnlySettles(): void
    {
        static::assertSame(
            [PaymentTransferResultBooker::STEP_SUCCEED],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_SUCCEEDED),
                PaymentTransferStates::STATE_PROCESSING
            )
        );
    }

    /**
     * A settled transfer has nothing left to succeed - and `succeed` from `succeeded` is not an edge.
     */
    public function testASucceededAnswerForASettledTransferChangesNothing(): void
    {
        static::assertSame(
            [],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_SUCCEEDED),
                PaymentTransferStates::STATE_SUCCEEDED
            )
        );
    }

    #[DataProvider('movingStates')]
    public function testAMovingAnswerProcessesASubmittedTransfer(string $state): void
    {
        static::assertSame(
            [PaymentTransferResultBooker::STEP_PROCESS],
            PaymentTransferReconciler::stepNames($this->answer($state), PaymentTransferStates::STATE_SUBMITTED)
        );
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function movingStates(): iterable
    {
        yield 'processing' => [TransferResult::STATE_PROCESSING];
        yield 'accepted' => [TransferResult::STATE_ACCEPTED];
    }

    public function testAnAwaitingConfirmAnswerMovesASubmittedTransferToTheConfirmation(): void
    {
        static::assertSame(
            [PaymentTransferResultBooker::STEP_AWAIT_CONFIRM],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_AWAITING_CONFIRM),
                PaymentTransferStates::STATE_SUBMITTED
            )
        );
    }

    /**
     * The transfer waits for the shopper already - asking it to wait again is not a transition.
     */
    public function testAnAwaitingConfirmAnswerForAWaitingTransferChangesNothing(): void
    {
        static::assertSame(
            [],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_AWAITING_CONFIRM),
                PaymentTransferStates::STATE_AWAITING_USER_CONFIRM
            )
        );
    }

    /**
     * `fail` is legal from every state the reconciler asks about - including `succeeded`, where stripe
     * arrives within five business days.
     */
    #[DataProvider('openStates')]
    public function testAFailedAnswerFailsEveryOpenState(string $currentState): void
    {
        static::assertSame(
            [PaymentTransferResultBooker::STEP_FAIL],
            PaymentTransferReconciler::stepNames($this->answer(TransferResult::STATE_FAILED), $currentState)
        );
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function openStates(): iterable
    {
        yield 'submitted' => [PaymentTransferStates::STATE_SUBMITTED];
        yield 'awaiting confirmation' => [PaymentTransferStates::STATE_AWAITING_USER_CONFIRM];
        yield 'processing' => [PaymentTransferStates::STATE_PROCESSING];
        yield 'succeeded' => [PaymentTransferStates::STATE_SUCCEEDED];
    }

    /**
     * Alipay refunds a card transfer and paypal returns a claimed payout - both are observed after the
     * money arrived.
     */
    public function testAReturnedAnswerMarksASettledTransfer(): void
    {
        static::assertSame(
            [PaymentTransferReconciler::STEP_MARK_RETURNED],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_RETURNED),
                PaymentTransferStates::STATE_SUCCEEDED
            )
        );
    }

    /**
     * Paypal's `UNCLAIMED -> RETURNED` never passes through `SUCCESS`: the item was never claimed, so
     * the transfer is `processing` when it comes back and moves straight on.
     */
    public function testAReturnedAnswerMarksAProcessingTransfer(): void
    {
        static::assertSame(
            [PaymentTransferReconciler::STEP_MARK_RETURNED],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_RETURNED),
                PaymentTransferStates::STATE_PROCESSING
            )
        );
    }

    /**
     * There is no `submitted -> returned` edge, so the transfer reaches `processing` first - the
     * return of a payout that never arrived is only expressible that way.
     */
    public function testAReturnedAnswerProcessesASubmittedTransferFirst(): void
    {
        static::assertSame(
            [PaymentTransferResultBooker::STEP_PROCESS, PaymentTransferReconciler::STEP_MARK_RETURNED],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_RETURNED),
                PaymentTransferStates::STATE_SUBMITTED
            )
        );
    }

    public function testAReturnedAnswerProcessesAWaitingTransferFirst(): void
    {
        static::assertSame(
            [PaymentTransferResultBooker::STEP_PROCESS, PaymentTransferReconciler::STEP_MARK_RETURNED],
            PaymentTransferReconciler::stepNames(
                $this->answer(TransferResult::STATE_RETURNED),
                PaymentTransferStates::STATE_AWAITING_USER_CONFIRM
            )
        );
    }

    /**
     * A channel that answers nothing must never move a transfer.
     */
    #[DataProvider('openStates')]
    public function testAnUnknownAnswerChangesNothing(string $currentState): void
    {
        static::assertSame([], PaymentTransferReconciler::stepNames($this->answer(TransferResult::STATE_UNKNOWN), $currentState));
    }

    /**
     * An interface that never declared a payout query is refused before anything is sent: payum would
     * otherwise fail inside the gateway and the caller would read it as a broken channel (502) instead
     * of "this interface can never answer what became of a payout".
     */
    public function testAnInterfaceWithoutTransferQueryIsRefusedBeforeAnythingIsSent(): void
    {
        $gateway = static::createMock(GatewayInterface::class);
        $gateway->expects($this->never())->method('execute');

        $transfer = $this->transfer([
            'statusMachineState' => $this->stateOf(PaymentTransferStates::STATE_SUBMITTED),
            'providerRef' => 'order-1',
        ]);

        $this->expectExceptionObject(PaymentProviderException::providerLacksCapability('alipay', PaymentCapability::TRANSFER_QUERY->value));

        $this->reconciler(
            configResolver: $this->resolverFor($gateway, [PaymentCapability::CAPTURE, PaymentCapability::TRANSFER]),
            transferService: $this->transferService($this->recipientRepository())
        )->reconcile($this->app('app-id'), $transfer);
    }

    /**
     * The credentials are resolved from the app - asking about a transfer of another app would move it
     * on this merchant account.
     */
    public function testATransferOfAnotherAppIsRefused(): void
    {
        try {
            $this->reconciler()->reconcile($this->app('app-id'), $this->transfer([
                'paymentAppId' => 'other-app',
                'statusMachineState' => $this->stateOf(PaymentTransferStates::STATE_SUBMITTED),
                'providerRef' => 'order-1',
            ]));
            static::fail('a payout of another app has to be refused');
        } catch (PaymentException $exception) {
            static::assertSame(PaymentException::TRANSFER_FOREIGN_APP, $exception->getErrorCode());
        }
    }

    /**
     * A `created` transfer was never handed to the interface and a terminal one has nothing left to
     * resolve. The resolver below knows no channel, so reaching it would raise
     * `PAYMENT__UNKNOWN_CHANNEL` - the answer `unknown` proves the channel was not asked at all.
     */
    #[DataProvider('closedStates')]
    public function testATransferThatIsNotOnItsWayIsNotAskedAbout(string $currentState): void
    {
        $result = $this->reconciler()->reconcile($this->app('app-id'), $this->transfer([
            'statusMachineState' => $this->stateOf($currentState),
            'providerRef' => 'order-1',
        ]));

        static::assertSame(TransferResult::STATE_UNKNOWN, $result->state);
        static::assertSame('', $result->providerStatus);
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function closedStates(): iterable
    {
        yield 'created' => [PaymentTransferStates::STATE_CREATED];
        yield 'failed' => [PaymentTransferStates::STATE_FAILED];
        yield 'canceled' => [PaymentTransferStates::STATE_CANCELED];
        yield 'returned' => [PaymentTransferStates::STATE_RETURNED];
    }

    public function testAnUnansweredAttemptWaitsWhenTheProviderNeedsItsOwnReference(): void
    {
        $gateway = static::createMock(GatewayInterface::class);
        $gateway->expects($this->never())->method('execute');
        $transfer = $this->transfer(['statusMachineState' => $this->stateOf(PaymentTransferStates::STATE_CREATED), 'submitAttempts' => 1]);

        $result = $this->reconciler(configResolver: $this->resolverFor($gateway))->reconcile($this->app('app-id'), $transfer);

        static::assertSame(TransferResult::STATE_UNKNOWN, $result->state);
    }

    public function testAQueryByMerchantNumberRecoversTheLostReferenceAndSettlesTheAttempt(): void
    {
        $gateway = static::createMock(GatewayInterface::class);
        $gateway->expects($this->once())->method('execute')->willReturnCallback(static function (PaymentTransferQuery $query): void {
            static::assertSame('commission0001', $query->transfer->outNo);
            $model = $query->getModel();
            static::assertInstanceOf(PaymentGatewayModel::class, $model);
            $model->offsetSet(PaymentGatewayModel::RESULT, new TransferQueryResult(TransferResult::STATE_SUCCEEDED, 'SUCCESS', 'order-1'));
        });
        $actions = [];
        $registry = static::createStub(StateMachineRegistry::class);
        $registry->method('transition')->willReturnCallback(static function (Transition $transition) use (&$actions): StateMachineStateCollection {
            $actions[] = $transition->getTransitionName();

            return new StateMachineStateCollection();
        });
        $transfer = $this->transfer(['statusMachineState' => $this->stateOf(PaymentTransferStates::STATE_CREATED), 'submitAttempts' => 1]);
        $reconciler = $this->reconciler(
            configResolver: $this->resolverFor($gateway, supportsQueryByOutNo: true),
            transferService: $this->transferService($this->recipientRepository(), $registry),
            lockedState: PaymentTransferStates::STATE_CREATED,
        );
        $reconciler->reconcile($this->app('app-id'), $transfer);

        static::assertSame([PaymentTransferStates::ACTION_SUBMIT, PaymentTransferStates::ACTION_PROCESS, PaymentTransferStates::ACTION_SUCCEED], $actions);
    }

    /**
     * An open transfer always names the object the submission created. A row without one is a defect
     * of the submission and is reported as such - not as a missing field of the recipient, which would
     * send whoever reads the log in the wrong direction.
     */
    public function testAnOpenTransferWithoutAProviderRefIsReportedAsADefect(): void
    {
        try {
            $this->reconciler()->reconcile($this->app('app-id'), $this->transfer([
                'statusMachineState' => $this->stateOf(PaymentTransferStates::STATE_SUBMITTED),
            ]));
            static::fail('an open transfer without a provider reference has to be reported');
        } catch (PaymentException $exception) {
            static::assertSame(PaymentException::TRANSFER_PROVIDER_REF_MISSING, $exception->getErrorCode());
            static::assertSame('commission0001', $exception->getParameter('outNo'));
        }
    }

    /**
     * The batch is the only thing that asks a payout nobody reported on, so what it selects - and what
     * it deliberately does not select - is the whole safety net.
     */
    public function testAnUnqueryablePayoutYieldsItsBatchPosition(): void
    {
        $first = $this->transfer(['id' => 'first', 'paymentApp' => null]);
        $second = $this->transfer(['id' => 'second', 'paymentApp' => null]);
        $select = static function (Criteria $criteria, Context $context, StaticEntityRepository $repository) use ($first, $second): PaymentTransferCollection {
            static::assertSame(['updatedAt', 'id'], array_map(static fn (FieldSorting $sort): string => $sort->getField(), array_values($criteria->getSorting())));
            $alreadyAsked = array_column(array_merge(...$repository->updates), 'id');

            return new PaymentTransferCollection([\in_array('first', $alreadyAsked, true) ? $second : $first]);
        };
        $repository = StaticEntityRepository::of(PaymentTransferCollection::class, [$select, $select]);
        $reconciler = $this->reconciler($repository);

        static::assertSame(0, $reconciler->reconcileDue(1));
        static::assertSame(0, $reconciler->reconcileDue(1));
        static::assertSame('first', $repository->updates[0][0]['id']);
        static::assertSame('second', $repository->updates[1][0]['id']);
        static::assertEquals(new \DateTimeImmutable(self::NOW), $repository->updates[0][0]['updatedAt']);
    }

    public function testTheBatchSelectsOnlyThePayoutsTheChannelMayStillMove(): void
    {
        $transferRepository = static::createMock(EntityRepository::class);
        $transferRepository->expects($this->once())
            ->method('search')
            ->with(static::callback(static function (Criteria $criteria): bool {
                $filters = $criteria->getFilters();

                static::assertCount(2, $filters);

                static::assertInstanceOf(OrFilter::class, $filters[0]);
                [$open, $unconfirmed] = $filters[0]->getQueries();
                static::assertInstanceOf(EqualsAnyFilter::class, $open);
                static::assertSame('statusId', $open->getField());
                static::assertSame(['state-submitted', 'state-processing', 'state-awaiting_user_confirm', 'state-succeeded'], $open->getValue());
                static::assertInstanceOf(AndFilter::class, $unconfirmed);
                static::assertEquals(new EqualsFilter('statusId', 'state-created'), $unconfirmed->getQueries()[0]);
                static::assertEquals(new RangeFilter('submitAttempts', [RangeFilter::GT => 0]), $unconfirmed->getQueries()[1]);
                static::assertEquals(new EqualsAnyFilter('provider', ['alipay', 'wechat']), $unconfirmed->getQueries()[2]);

                $window = [RangeFilter::GTE => '2026-09-18 09:00:00.000'];
                static::assertEquals(new OrFilter([
                    new RangeFilter('submittedAt', $window),
                    new RangeFilter('createdAt', $window),
                ]), $filters[1]);

                // all three are read by reconcile(): without the state every row would look closed,
                // without the app the credentials cannot be resolved, without the recipient alipay
                // cannot be asked at all
                static::assertSame(
                    ['statusMachineState', 'paymentApp', 'recipient'],
                    array_keys($criteria->getAssociations())
                );

                // A queried payout yields its place even while its state remains open.
                $sorting = array_values($criteria->getSorting());
                static::assertCount(2, $sorting);
                static::assertSame('updatedAt', $sorting[0]->getField());
                static::assertSame('id', $sorting[1]->getField());
                static::assertSame(FieldSorting::ASCENDING, $sorting[0]->getDirection());

                static::assertSame(25, $criteria->getLimit());

                return true;
            }))
            ->willReturn($this->transferResult());

        $factory = PlatformProviders::factory();
        $providers = new PaymentProviderRegistry([
            $factory->create(PlatformProviders::alipay()),
            $factory->create(PlatformProviders::wechat()),
            PaymentTransferRulesFixture::registry()->get('stripe'),
        ]);
        $reconciler = $this->reconciler($transferRepository, providers: $providers);

        static::assertSame(0, $reconciler->reconcileDue(25));
    }

    /**
     * A payout the channel cannot be asked about must not keep the others from being asked - the next
     * run tries it again. Only the answered one counts, so the caller can tell a quiet batch from a
     * working one.
     */
    public function testOnePayoutTheChannelCannotBeAskedAboutDoesNotStopTheBatch(): void
    {
        // the channel of the first transfer is known to the resolver, the one of the second is not
        $answered = $this->transfer([
            'providerRef' => 'order-1',
            'paymentApp' => $this->app('app-id'),
            'statusMachineState' => $this->stateOf(PaymentTransferStates::STATE_SUBMITTED),
        ]);
        $broken = $this->transfer([
            'id' => 'transfer-id-2',
            'outNo' => 'commission0002',
            'providerRef' => 'order-2',
            'channel' => 'wechat_transfer',
            'paymentApp' => $this->app('app-id'),
            'statusMachineState' => $this->stateOf(PaymentTransferStates::STATE_SUBMITTED),
        ]);

        $gateway = static::createMock(GatewayInterface::class);
        $gateway->expects($this->once())
            ->method('execute')
            ->with(static::isInstanceOf(PaymentTransferQuery::class))
            ->willReturnCallback(static function (PaymentTransferQuery $query): void {
                $model = $query->getModel();
                static::assertInstanceOf(PaymentGatewayModel::class, $model);

                $model->offsetSet(
                    PaymentGatewayModel::RESULT,
                    new TransferQueryResult(TransferResult::STATE_PROCESSING, 'PROCESSING')
                );
            });

        $registry = static::createMock(StateMachineRegistry::class);
        $registry->expects($this->once())
            ->method('transition')
            ->with(static::callback(
                static fn (Transition $transition): bool => $transition->getTransitionName() === PaymentTransferStates::ACTION_PROCESS
            ))
            ->willReturn(new StateMachineStateCollection());

        $transferRepository = static::createStub(EntityRepository::class);
        $transferRepository->method('search')->willReturn($this->transferResult($answered, $broken));

        $logger = static::createMock(LoggerInterface::class);
        $logger->expects($this->once())
            ->method('warning')
            ->with(
                'Reconciling the payout with the channel failed.',
                static::callback(static function (array $context): bool {
                    // the out number names the payout support has to look at, the channel says where
                    static::assertSame('commission0002', $context['outNo']);
                    static::assertSame('alipay', $context['provider']);
                    static::assertSame('wechat_transfer', $context['channel']);
                    static::assertArrayHasKey('error', $context);

                    return true;
                })
            );

        $reconciler = $this->reconciler(
            $transferRepository,
            $this->stateRepository(),
            $this->resolverFor($gateway),
            $this->transferService($this->recipientRepository(), $registry),
            $logger
        );

        static::assertSame(1, $reconciler->reconcileDue());
    }

    /**
     * The foreign key to the app is required - an app that did not load is a defect of the query, and
     * one the batch has to report instead of hiding. Asking anyway would resolve credentials of
     * nothing.
     */
    public function testAPayoutWhoseAppWasNotLoadedIsReportedInsteadOfAsked(): void
    {
        $orphan = $this->transfer(['providerRef' => 'order-1']);

        $gateway = static::createMock(GatewayInterface::class);
        $gateway->expects($this->never())->method('execute');

        $transferRepository = static::createStub(EntityRepository::class);
        $transferRepository->method('search')->willReturn($this->transferResult($orphan));

        // exactly one warning: the row is reported as not loaded, not as a failed query
        $logger = static::createMock(LoggerInterface::class);
        $logger->expects($this->once())
            ->method('warning')
            ->with(
                'The payout cannot be asked about, its app was not loaded.',
                static::callback(static fn (array $context): bool => $context['outNo'] === 'commission0001')
            );

        $reconciler = $this->reconciler(
            $transferRepository,
            $this->stateRepository(),
            $this->resolverFor($gateway),
            $this->transferService($this->recipientRepository()),
            $logger
        );

        static::assertSame(0, $reconciler->reconcileDue());
    }

    /**
     * A state machine without one of the open states would silently never select its payouts - they
     * would wait forever without a single log line. A broken installation has to say so instead.
     */
    public function testAStateMachineMissingAnOpenStateFailsTheBatchInsteadOfSkippingItsPayouts(): void
    {
        $transferRepository = static::createMock(EntityRepository::class);
        $transferRepository->expects($this->never())->method('search');

        $reconciler = $this->reconciler(
            $transferRepository,
            $this->stateRepository(
                PaymentTransferStates::STATE_SUBMITTED,
                PaymentTransferStates::STATE_PROCESSING,
                PaymentTransferStates::STATE_AWAITING_USER_CONFIRM
            )
        );

        try {
            $reconciler->reconcileDue();
            static::fail('a state machine that does not declare every open state has to be reported');
        } catch (PaymentException $exception) {
            static::assertSame(PaymentException::STATE_MACHINE_INVALID, $exception->getErrorCode());
            static::assertSame(PaymentTransferStates::STATE_MACHINE, $exception->getParameter('stateMachine'));
        }
    }

    /**
     * @param EntityRepository<PaymentTransferCollection>|null $transferRepository
     * @param EntityRepository<StateMachineStateCollection>|null $stateRepository
     */
    private function reconciler(
        ?EntityRepository $transferRepository = null,
        ?EntityRepository $stateRepository = null,
        ?PaymentConfigResolver $configResolver = null,
        ?PaymentTransferService $transferService = null,
        ?LoggerInterface $logger = null,
        string $lockedState = PaymentTransferStates::STATE_SUBMITTED,
        ?PaymentProviderRegistry $providers = null,
    ): PaymentTransferReconciler {
        $transferService ??= $this->transferService();

        return new PaymentTransferReconciler(
            $configResolver ?? $this->configResolver(),
            $transferService,
            $transferRepository ?? static::createStub(EntityRepository::class),
            $stateRepository ?? $this->stateRepository(),
            new MockClock(self::NOW),
            $logger ?? static::createStub(LoggerInterface::class),
            PaymentTransferReconcilerFixture::resultBooker($transferService, $lockedState),
            $providers ?? PaymentTransferRulesFixture::registry(),
        );
    }

    /**
     * @return EntityRepository<StateMachineStateCollection>
     */
    private function stateRepository(string ...$states): EntityRepository
    {
        $states = $states === [] ? [
            PaymentTransferStates::STATE_CREATED,
            PaymentTransferStates::STATE_SUBMITTED,
            PaymentTransferStates::STATE_PROCESSING,
            PaymentTransferStates::STATE_AWAITING_USER_CONFIRM,
            PaymentTransferStates::STATE_SUCCEEDED,
        ] : $states;

        $rows = [];
        foreach ($states as $state) {
            $entity = new StateMachineStateEntity();
            $entity->setId('state-' . $state);
            $entity->setTechnicalName($state);
            $rows[] = $entity;
        }

        $repository = static::createStub(EntityRepository::class);
        $repository->method('search')->willReturn(new EntitySearchResult(
            'state_machine_state',
            \count($rows),
            new StateMachineStateCollection($rows),
            null,
            new Criteria(),
            Context::createDefaultContext()
        ));

        return $repository;
    }

    /**
     * @return EntityRepository<PaymentTransferRecipientCollection>
     */
    private function recipientRepository(): EntityRepository
    {
        $repository = static::createStub(EntityRepository::class);
        $repository->method('search')->willReturn(new EntitySearchResult(
            PaymentTransferRecipientEntity::ENTITY_NAME,
            1,
            new PaymentTransferRecipientCollection([$this->recipient()]),
            null,
            new Criteria(),
            Context::createDefaultContext()
        ));

        return $repository;
    }

    /**
     * A resolver that actually resolves: one app, authorized for alipay, with the channel enabled - and
     * the given gateway handed out by the factory of the interface.
     *
     * @param list<PaymentCapability> $capabilities
     */
    private function resolverFor(GatewayInterface $gateway, array $capabilities = self::TRANSFER_CAPABILITIES, bool $supportsQueryByOutNo = false): PaymentConfigResolver
    {
        $cipher = new PaymentCredentialCipher(self::SECRET);

        $channel = new PaymentProduct(
            technicalName: 'alipay_h5',
            providerTechnicalName: 'alipay',
            method: 'alipay',
            label: 'Alipay H5',
            interactions: [PaymentInteraction::REDIRECT],
        );

        $gatewayFactory = static::createStub(PaymentGatewayFactory::class);
        $gatewayFactory->method('createForPayment')->willReturn($gateway);

        $provider = new PaymentProvider(
            technicalName: 'alipay',
            label: 'Alipay',
            credentials: [],
            products: ['alipay_h5' => $channel],
            gatewayFactory: $gatewayFactory,
            notificationExtractor: static::createStub(PaymentNotificationExtractorInterface::class),
            capabilities: $capabilities,
            transferRules: new PaymentTransferRules([], supportsQueryByOutNo: $supportsQueryByOutNo),
        );

        return PaymentTransferRulesFixture::boundResolver($provider, $cipher);
    }

    /**
     * @return EntitySearchResult<PaymentTransferCollection>
     */
    private function transferResult(PaymentTransferEntity ...$transfers): EntitySearchResult
    {
        return new EntitySearchResult(
            PaymentTransferEntity::ENTITY_NAME,
            \count($transfers),
            new PaymentTransferCollection($transfers),
            null,
            new Criteria(),
            Context::createDefaultContext()
        );
    }

    private function recipient(): PaymentTransferRecipientEntity
    {
        $recipient = new PaymentTransferRecipientEntity();
        $recipient->id = 'recipient-id';
        $recipient->paymentAppId = 'app-id';
        $recipient->provider = 'alipay';
        $recipient->identityType = 'alipay_user_id';
        $recipient->identityValue = 'ciphertext';
        $recipient->identityHash = str_repeat('a', 64);
        $recipient->onboardingStatus = PaymentTransferStates::ONBOARDING_REGISTERED;
        $recipient->payoutEnabled = true;

        $recipient->setUniqueIdentifier($recipient->id);

        return $recipient;
    }

    /**
     * A resolver that knows no interface and no channel: any attempt to resolve one fails loudly, which
     * is what proves a guard ran before the channel was reached.
     */
    private function configResolver(): PaymentConfigResolver
    {
        $providers = new PaymentProviderRegistry([]);

        return new PaymentConfigResolver(
            $providers,
            new PaymentProductRegistry($providers),
            static::createStub(EntityRepository::class),
            static::createStub(EntityRepository::class),
            new PaymentCredentialCipher(self::SECRET),
            static::createStub(EntityRepository::class),
        );
    }

    /**
     * @param EntityRepository<PaymentTransferRecipientCollection>|null $recipients
     */
    private function transferService(?EntityRepository $recipients = null, ?StateMachineRegistry $registry = null): PaymentTransferService
    {
        $transfers = static::createStub(EntityRepository::class);
        $recipients ??= static::createStub(EntityRepository::class);

        $registry ??= static::createStub(StateMachineRegistry::class);
        $initialStateIdLoader = static::createStub(InitialStateIdLoader::class);
        $initialStateIdLoader->method('get')->willReturn('state-created');

        $cipher = new PaymentCredentialCipher(self::SECRET);

        return new PaymentTransferService(
            $transfers,
            $recipients,
            new PaymentTransferStateHandler($registry),
            new PaymentTransferRecipientService($recipients, $cipher, new MockClock(self::NOW), PaymentTransferRulesFixture::registry()),
            $cipher,
            $initialStateIdLoader,
            new MockClock(self::NOW),
            PaymentTransferRulesFixture::registry(),
            NumberRangeFixture::generator('PT1001'),
            PaymentTransferRulesFixture::resolvedConfig(),
            new PaymentAccountLockStub(),
        );
    }

    private function answer(string $state): TransferQueryResult
    {
        return new TransferQueryResult($state, strtoupper($state));
    }

    private function app(string $id): PaymentAppEntity
    {
        $app = new PaymentAppEntity();
        $app->id = $id;
        $app->type = PaymentAppEntity::TYPE_EXTERNAL;

        return $app;
    }

    /**
     * @param array<string, mixed> $overrides
     */
    private function transfer(array $overrides = []): PaymentTransferEntity
    {
        $transfer = new PaymentTransferEntity();
        $transfer->id = str_repeat('a', 32);
        $transfer->paymentAppId = 'app-id';
        $transfer->accountId = 'account-id';
        $transfer->transferNo = 'PT261018090000ABCDEF0123';
        $transfer->outNo = 'commission0001';
        $transfer->recipientId = 'recipient-id';
        $transfer->provider = 'alipay';
        $transfer->channel = 'alipay_h5';
        $transfer->amount = 100;
        $transfer->currency = 'CNY';
        $transfer->statusId = 'status-id';
        $transfer->submitAttempts = 0;
        $transfer->assign($overrides);

        $transfer->setUniqueIdentifier($transfer->id);

        return $transfer;
    }

    private function stateOf(string $technicalName): StateMachineStateEntity
    {
        $state = new StateMachineStateEntity();
        $state->setUniqueIdentifier($technicalName);
        $state->setTechnicalName($technicalName);

        return $state;
    }
}
