<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\System\Payment\Transfer;

use Doctrine\DBAL\Connection;
use Payum\Core\GatewayInterface;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Clock\ClockInterface;
use Psr\Log\NullLogger;
use Shopwell\Core\Framework\Api\Context\AdminApiSource;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingService;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingStore;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Event\ApprovalNodeEnteredEvent;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskNotifier;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\ApprovalTimeoutPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\OverdueApprovalTask;
use Shopwell\Core\Framework\ApprovalFlow\Graph\DraftGraph;
use Shopwell\Core\Framework\ApprovalFlow\Node\Copy\ApprovalCopyDelivery;
use Shopwell\Core\Framework\ApprovalFlow\Node\Copy\CopyNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalDesignCatalog;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalRequestQuery;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalRequestView;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestEntity;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestService;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResult;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultEntity;
use Shopwell\Core\Framework\ApprovalFlow\ScheduledTask\RemindOverdueApprovalsTaskHandler;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsFilter;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Notification\NotificationEntity;
use Shopwell\Core\Framework\Notification\NotificationService;
use Shopwell\Core\Framework\Test\TestCaseBase\DatabaseTransactionBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\KernelTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseHelper\TestUser;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\System\Payment\Api\Struct\PaymentTransferDraft;
use Shopwell\Core\System\Payment\App\PaymentAppEntity;
use Shopwell\Core\System\Payment\App\PaymentCredentialCipher;
use Shopwell\Core\System\Payment\Exception\PaymentGatewayException;
use Shopwell\Core\System\Payment\Exception\PaymentTransferException;
use Shopwell\Core\System\Payment\Gateway\PaymentGatewayFactory;
use Shopwell\Core\System\Payment\Gateway\PaymentGatewayModel;
use Shopwell\Core\System\Payment\Gateway\Request\PaymentTransferQuery;
use Shopwell\Core\System\Payment\Gateway\Request\PaymentTransferRequest;
use Shopwell\Core\System\Payment\Gateway\Request\TransferQueryResult;
use Shopwell\Core\System\Payment\Gateway\Request\TransferResult;
use Shopwell\Core\System\Payment\Provider\Config\PaymentConfigResolver;
use Shopwell\Core\System\Payment\Provider\PaymentProvider;
use Shopwell\Core\System\Payment\Provider\PaymentProviderRegistry;
use Shopwell\Core\System\Payment\Provider\ResolvedPaymentConfig;
use Shopwell\Core\System\Payment\ScheduledTask\ReconcileOpenPaymentTransfersTaskHandler;
use Shopwell\Core\System\Payment\Transfer\Api\PaymentTransferPresenter;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalBooking;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalException;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalRequestService;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalRequestStore;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalResultHandler;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalService;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalView;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferBooking;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferEntity;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferReconciler;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferResultBooker;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferService;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferStates;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferSubmitter;
use Shopwell\Core\Test\Integration\EventDispatcher\EventHookDispatcher;
use Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\_fixtures\ApprovalRuntimeFixture;
use Shopwell\Tests\Integration\Core\System\Payment\Transfer\_fixtures\PaymentTransferApprovalFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Graph\_fixtures\GraphFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures\PublicationFixture;
use Symfony\Component\DependencyInjection\ContainerBuilder;
use Symfony\Component\DependencyInjection\Reference;
use Symfony\Component\Filesystem\Filesystem;

/**
 * @internal
 */
#[Package('framework')]
class PaymentTransferApprovalExecutionTest extends TestCase
{
    use DatabaseTransactionBehaviour;
    use KernelTestBehaviour;

    private Connection $connection;

    private Filesystem $filesystem;

    private string $directory;

    private ContainerBuilder $runtime;

    private string $reviewerId;

    private PaymentTransferEntity $transfer;

    private ApprovalRequestEntity $request;

    protected function setUp(): void
    {
        $kernel = static::getContainer();
        $this->connection = $kernel->get(Connection::class);
        $this->filesystem = new Filesystem();
        $this->directory = sys_get_temp_dir() . '/transfer-execution-' . Uuid::randomHex();
        $this->runtime = ApprovalRuntimeFixture::container($kernel, PublicationFixture::writeManifest($this->filesystem, $this->directory));
        $this->reviewerId = Uuid::randomHex();
        $locale = $this->connection->fetchOne('SELECT id FROM locale LIMIT 1');
        static::assertIsString($locale);
        $kernel->get('user.repository')->create([[
            'id' => $this->reviewerId, 'username' => $this->reviewerId, 'name' => 'Transfer reviewer',
            'email' => $this->reviewerId . '@example.test', 'password' => 'shopwell', 'active' => true,
            'localeId' => Uuid::fromBytesToHex($locale),
        ]], Context::createDefaultContext());
        $this->submitTransfer(GraphFixture::json());
    }

    protected function tearDown(): void
    {
        $this->filesystem->remove($this->directory);
    }

    public function testAnAppliedApprovalAuthorizesTheOriginalTransfer(): void
    {
        $result = $this->complete(ApprovalOutcome::Approved);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, Context::createDefaultContext());

        $recipient = static::getContainer()->get(PaymentTransferApprovalService::class)->assertApproved($this->transfer);
        static::assertSame($this->transfer->recipientId, $recipient->id);
        static::assertNotNull($this->transfer->recipient);
        static::assertSame($this->transfer->recipient->identityValue, $recipient->identityValue);
        static::getContainer()->get(PaymentTransferResultBooker::class)->claim($this->transfer);

        static::assertSame(1, static::getContainer()->get(PaymentTransferService::class)->getById($this->transfer->id)->submitAttempts);
    }

    #[DataProvider('sequentialDecisions')]
    public function testSequentialReviewAssignsOnlyTheNextReviewer(ApprovalOutcome $secondDecision): void
    {
        $first = TestUser::createNewTestUser($this->connection)->getUserId();
        $secondReviewer = TestUser::createNewTestUser($this->connection, ['approval_flow:access', ApprovalInstanceService::DECIDE_PRIVILEGE]);
        $second = $secondReviewer->getUserId();
        $third = TestUser::createNewTestUser($this->connection)->getUserId();
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(GraphFixture::json()));
        $graph->nodes[1]->config->assignees = [(object) ['kind' => 'core:users', 'userIds' => [$first, $second, $third]]];
        $graph->nodes[1]->config->timeout = ['minutes' => 5, 'policy' => 'core:notify'];
        $graph->nodes[1]->config->policy = (object) ['kind' => 'core:sequential', 'reject' => 'veto'];
        $this->submitTransfer(json_encode($graph, \JSON_THROW_ON_ERROR), 1);

        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $instanceId = $this->request->getInstanceId();
        $requestId = $this->request->getId();
        $system = Context::createDefaultContext();
        static::assertSame([$requestId], $this->pendingRequestIds($this->reviewerContext($first)));
        static::assertSame([], $this->pendingRequestIds($this->reviewerContext($second)));
        static::assertSame([], $this->pendingRequestIds($this->reviewerContext($third)));

        $review = $this->pendingReview();
        static::assertSame([], $instances->transferCandidates($instanceId, $review['taskId'], $secondReviewer->getName(), $this->reviewerContext($first)));
        $clock = static::getContainer()->get(ClockInterface::class);
        $earliestDeadline = $clock->now()->getTimestamp() + 300;
        $command = Uuid::randomHex();
        $decision = $instances->decide($instanceId, $review['taskId'], $command, 2, ApprovalOutcome::Approved, '', $this->reviewerContext($first));
        $replay = $instances->decide($instanceId, $review['taskId'], $command, 2, ApprovalOutcome::Approved, '', $this->reviewerContext($first));
        static::assertSame($decision->aggregateVersion, $replay->aggregateVersion);
        static::assertSame([], $this->pendingRequestIds($this->reviewerContext($first)));
        static::assertSame([$requestId], $this->pendingRequestIds($this->reviewerContext($second)));
        static::assertSame([], $this->pendingRequestIds($this->reviewerContext($third)));
        $this->assertClaimBlocked('pending');
        $assigned = $this->connection->fetchFirstColumn(
            'SELECT LOWER(HEX(recipient_user_id)) FROM notification WHERE recipient_user_id IN (:second, :third) AND message = :message',
            ['second' => Uuid::fromHexToBytes($second), 'third' => Uuid::fromHexToBytes($third), 'message' => 'sw-approval-flow.notification.assigned'],
        );
        static::assertSame([$second], $assigned);

        $review = $this->pendingReview();
        $dueAt = $this->connection->fetchOne('SELECT due_at FROM approval_flow_task WHERE id = :id', ['id' => Uuid::fromHexToBytes($review['taskId'])]);
        static::assertIsString($dueAt);
        $deadline = new \DateTimeImmutable($dueAt, new \DateTimeZone('UTC'));
        static::assertGreaterThanOrEqual($earliestDeadline, $deadline->getTimestamp());
        static::assertLessThanOrEqual($clock->now()->getTimestamp() + 300, $deadline->getTimestamp());

        $decision = $instances->decide($instanceId, $review['taskId'], Uuid::randomHex(), $decision->aggregateVersion, $secondDecision, '', $this->reviewerContext($second));
        if ($secondDecision === ApprovalOutcome::Approved) {
            static::assertSame([$requestId], $this->pendingRequestIds($this->reviewerContext($third)));
            $review = $this->pendingReview();
            $decision = $instances->decide($instanceId, $review['taskId'], Uuid::randomHex(), $decision->aggregateVersion, ApprovalOutcome::Approved, '', $this->reviewerContext($third));
        }
        $instances->progress($instanceId, $review['executionId'], Uuid::randomHex(), $decision->aggregateVersion, $system);
        $detail = static::getContainer()->get(ApprovalRequestQuery::class)->detail($requestId, $this->reviewerContext($first));
        $reviewers = $secondDecision === ApprovalOutcome::Approved ? [$first, $second, $third] : [$first, $second];
        static::assertSame($reviewers, array_column($detail['decisions'], 'assigneeId'));
        static::assertCount(\count($reviewers), $detail['tasks']);
        static::assertSame([], $this->pendingRequestIds($this->reviewerContext($third)));

        $result = $this->approvalResult();
        static::assertSame($secondDecision, $result->outcome);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, $system);
        if ($secondDecision === ApprovalOutcome::Rejected) {
            $this->assertClaimBlocked('rejected');
        } else {
            static::assertSame($this->transfer->recipientId, static::getContainer()->get(PaymentTransferApprovalService::class)->assertApproved($this->transfer)->id);
        }
    }

    public static function sequentialDecisions(): iterable
    {
        yield 'all three reviewers approve' => [ApprovalOutcome::Approved];
        yield 'the second reviewer rejects' => [ApprovalOutcome::Rejected];
    }

    public function testActivatingAReleaseWithFinanceReviewOnlyChangesNewTransferRequests(): void
    {
        $kernel = static::getContainer();
        $system = Context::createDefaultContext();
        $releases = $this->runtime->get(ApprovalReleaseService::class);
        $binding = $kernel->get(ApprovalBindingStore::class)->active('payment:transfer', $system);
        $original = $releases->read($binding->getReleaseId(), $system);
        $financeId = TestUser::createNewTestUser($this->connection)->getUserId();
        $finance = $this->reviewerContext($financeId);
        $graph = $this->graphWithFinalReview($financeId);
        $draft = $this->runtime->get(ApprovalDraftService::class)->save($original->getDefinitionId(), $original->getDraftRevision(), $graph, $system);
        $updated = $releases->publish($draft->definitionId, $draft->revision, $releases->preview($draft, $draft->revision), $system);
        static::assertTrue($releases->read($original->getId(), $system)->getActive());
        static::assertFalse($releases->read($updated->id, $system)->getActive());

        $this->runtime->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $updated->id, 1, 1, $system);
        $newTransfer = PaymentTransferApprovalFixture::create($kernel);
        $newRequest = $this->submitForApproval($newTransfer);
        $reviewer = $this->reviewerContext();
        static::assertEqualsCanonicalizing([$this->request->getId(), $newRequest->getId()], $this->pendingRequestIds($reviewer));
        static::assertSame([], $this->pendingRequestIds($finance));
        static::assertFalse($releases->read($original->getId(), $system)->getActive());
        static::assertTrue($releases->read($updated->id, $system)->getActive());

        $requests = $kernel->get(ApprovalRequestQuery::class);
        static::assertSame($original->getDraftRevision(), $requests->detail($this->request->getId(), $reviewer)['diagrams'][0]['draftRevision']);
        static::assertSame($draft->revision, $requests->detail($newRequest->getId(), $reviewer)['diagrams'][0]['draftRevision']);

        $handler = $kernel->get(PaymentTransferApprovalResultHandler::class);
        $approved = $this->complete(ApprovalOutcome::Approved);
        static::assertSame($original->getId(), $approved->releaseId);
        $handler->handle($approved, $this->request, $system);
        static::assertSame($this->transfer->recipientId, $kernel->get(PaymentTransferApprovalService::class)->assertApproved($this->transfer)->id);
        static::assertSame([$newRequest->getId()], $this->pendingRequestIds($reviewer));

        $instanceId = $newRequest->getInstanceId();
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $review = $this->pendingReview($instanceId);
        $decision = $instances->decide($instanceId, $review['taskId'], Uuid::randomHex(), 2, ApprovalOutcome::Approved, '', $reviewer);
        $progress = $instances->progress($instanceId, $review['executionId'], Uuid::randomHex(), $decision->aggregateVersion, $system);
        static::assertSame([], $this->pendingRequestIds($reviewer));
        static::assertSame([$newRequest->getId()], $this->pendingRequestIds($finance));
        $this->assertClaimBlocked('pending', $newTransfer);

        $review = $this->pendingReview($instanceId);
        $decision = $instances->decide($instanceId, $review['taskId'], Uuid::randomHex(), $progress->aggregateVersion, ApprovalOutcome::Rejected, 'Recipient not verified.', $finance);
        $instances->progress($instanceId, $review['executionId'], Uuid::randomHex(), $decision->aggregateVersion, $system);
        $rejected = $this->approvalResult($instanceId);
        static::assertSame($updated->id, $rejected->releaseId);
        $handler->handle($rejected, $newRequest, $system);
        static::assertSame([], $this->pendingRequestIds($finance));
        $this->assertClaimBlocked('rejected', $newTransfer);
    }

    public function testThePayoutUsesTheApprovedRecipientAndCannotBeSubmittedTwice(): void
    {
        $result = $this->complete(ApprovalOutcome::Approved);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, Context::createDefaultContext());
        $cipher = static::getContainer()->get(PaymentCredentialCipher::class);
        $gateway = static::createMock(GatewayInterface::class);
        $gateway->expects($this->once())->method('execute')->willReturnCallback(static function (PaymentTransferRequest $request) use ($cipher): void {
            static::assertSame(100, $request->transfer->amount);
            static::assertSame('CNY', $request->transfer->currency);
            static::assertSame('recipient', $cipher->decryptValue($request->recipient->identityValue));
            $model = $request->getModel();
            static::assertInstanceOf(PaymentGatewayModel::class, $model);
            $model->offsetSet(PaymentGatewayModel::RESULT, new TransferResult(TransferResult::STATE_UNKNOWN));
        });
        $app = new PaymentAppEntity();
        $app->id = $this->transfer->paymentAppId;
        $submitter = $this->submitter($gateway);

        $submitter->submit($app, $this->transfer);

        static::assertSame(1, static::getContainer()->get(PaymentTransferService::class)->getById($this->transfer->id)->submitAttempts);
        $this->expectExceptionObject(PaymentTransferException::transferAlreadyFinalized($this->transfer->outNo, 'unknown'));
        $submitter->submit($app, $this->transfer);
    }

    /**
     * @return iterable<string, array{TransferQueryResult, string}>
     */
    public static function confirmedPayouts(): iterable
    {
        yield 'paid' => [new TransferQueryResult(TransferResult::STATE_SUCCEEDED, 'SUCCESS', 'payout-1'), PaymentTransferStates::STATE_SUCCEEDED];
        yield 'failed after the channel created an order' => [
            new TransferQueryResult(TransferResult::STATE_FAILED, 'FAIL', 'payout-1', failureCode: 'PAYEE_NOT_EXIST', failureReason: '收款账户不存在'),
            PaymentTransferStates::STATE_FAILED,
        ];
        yield 'refused without a channel order' => [
            new TransferQueryResult(TransferResult::STATE_FAILED, 'FAIL', failureCode: 'PAYEE_NOT_EXIST', failureReason: '收款账户不存在'),
            PaymentTransferStates::STATE_FAILED,
        ];
    }

    #[DataProvider('confirmedPayouts')]
    public function testTheScheduledTaskSettlesALostSubmissionResponseWithoutAProviderCallback(TransferQueryResult $answer, string $expectedState): void
    {
        $kernel = static::getContainer();
        $service = $kernel->get(PaymentTransferService::class);
        $booker = $kernel->get(PaymentTransferResultBooker::class);
        $approvals = $kernel->get(PaymentTransferApprovalService::class);
        $result = $this->complete(ApprovalOutcome::Approved);
        $kernel->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, Context::createDefaultContext());

        // The application predates the query window, but Finance releases it today.
        $this->connection->executeStatement('UPDATE payment_transfer SET created_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 40 DAY) WHERE id = ?', [Uuid::fromHexToBytes($this->transfer->id)]);
        $unsubmitted = PaymentTransferApprovalFixture::create($kernel);
        $unsupported = PaymentTransferApprovalFixture::create($kernel);
        $this->connection->executeStatement('UPDATE payment_transfer SET provider = \'reference_only\', submit_attempts = 1 WHERE id = ?', [Uuid::fromHexToBytes($unsupported->id)]);

        $requests = [];
        $gateway = static::createStub(GatewayInterface::class);
        $gateway->method('execute')->willReturnCallback(static function (PaymentTransferRequest|PaymentTransferQuery $request) use (&$requests, $answer): void {
            $requests[] = [$request::class, $request->transfer->outNo];
            if ($request instanceof PaymentTransferRequest) {
                throw new \RuntimeException('Payout response timed out.');
            }

            $model = $request->getModel();
            static::assertInstanceOf(PaymentGatewayModel::class, $model);
            $model->offsetSet(PaymentGatewayModel::RESULT, \count($requests) === 2
                ? new TransferQueryResult(TransferResult::STATE_UNKNOWN, '')
                : $answer);
        });
        $resolver = $this->transferResolver($gateway);
        $app = new PaymentAppEntity();
        $app->id = $this->transfer->paymentAppId;
        $submitter = new PaymentTransferSubmitter($resolver, $booker, $approvals);
        try {
            $submitter->submit($app, $this->transfer);
            static::fail('The simulated payout timed out.');
        } catch (PaymentGatewayException $exception) {
            static::assertSame(PaymentGatewayException::GATEWAY_ERROR, $exception->getErrorCode());
        }

        $logger = new NullLogger();
        $reconciler = new PaymentTransferReconciler(
            $resolver,
            $service,
            $kernel->get('payment_transfer.repository'),
            $kernel->get('state_machine_state.repository'),
            $kernel->get(ClockInterface::class),
            $logger,
            $booker,
            $kernel->get(PaymentProviderRegistry::class),
        );
        $task = new ReconcileOpenPaymentTransfersTaskHandler($kernel->get('scheduled_task.repository'), $logger, $reconciler);

        $task->run();
        $applicant = new AdminApiSource($this->request->getInitiatorId());
        $applicant->setPermissions(['payment_transfer:read']);
        $context = Context::createDefaultContext($applicant);
        $notifications = $kernel->get(NotificationService::class);
        static::assertCount(0, $notifications->getNotifications($context, 10, null)['notifications']);
        $pending = $service->getById($this->transfer->id);
        static::assertSame(PaymentTransferStates::STATE_CREATED, $pending->statusMachineState?->getTechnicalName());
        static::assertNull($pending->providerRef);
        static::assertNotNull($pending->submittedAt);

        $task->run();
        $settled = $service->getById($this->transfer->id);
        static::assertSame($expectedState, $settled->statusMachineState?->getTechnicalName());
        static::assertSame($answer->providerRef, $settled->providerRef);
        static::assertSame($answer->failureCode, $settled->failureCode);
        static::assertSame($answer->failureReason, $settled->failureReason);
        if ($expectedState === PaymentTransferStates::STATE_FAILED) {
            $task->run();
            $received = $notifications->getNotifications($context, 10, null)['notifications'];
            static::assertCount(1, $received);
            $notice = $received->first();
            static::assertNotNull($notice);
            static::assertSame($this->request->getInitiatorId(), $notice->getRecipientUserId());
            static::assertSame('sw-finance.transfer.notification.payoutFailed', $notice->getMessage());
            static::assertEquals([[
                'label' => $settled->transferNo,
                'route' => ['name' => 'sw.finance.transferDetail', 'params' => ['id' => $settled->id]],
            ]], $notice->getActions());
            $outsider = new AdminApiSource(Uuid::randomHex());
            $outsider->setIsAdmin(true);
            static::assertCount(0, $notifications->getNotifications(Context::createDefaultContext($outsider), 10, null)['notifications']);
        } else {
            static::assertCount(0, $notifications->getNotifications($context, 10, null)['notifications']);
        }

        static::assertSame(1, $settled->submitAttempts);
        static::assertEquals($pending->submittedAt, $settled->submittedAt);
        static::assertSame([
            [PaymentTransferRequest::class, $this->transfer->outNo],
            [PaymentTransferQuery::class, $this->transfer->outNo],
            [PaymentTransferQuery::class, $this->transfer->outNo],
        ], $requests);
        static::assertEquals($unsubmitted->getUpdatedAt(), $service->getById($unsubmitted->id)->getUpdatedAt());
        static::assertEquals($unsupported->getUpdatedAt(), $service->getById($unsupported->id)->getUpdatedAt());
    }

    public function testFailedPayoutIsRecordedAfterTheApplicantIsDeleted(): void
    {
        $kernel = static::getContainer();
        $attempted = $this->claimApprovedTransfer();
        $kernel->get('user.repository')->delete([['id' => $this->request->getInitiatorId()]], Context::createDefaultContext());

        $transfers = $kernel->get(PaymentTransferService::class);
        $transfers->markFailed($attempted, 'PAYEE_NOT_EXIST', 'Unknown recipient');

        static::assertSame('PAYEE_NOT_EXIST', $transfers->getById($attempted->id)->failureCode);
        static::assertSame(0, (int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM notification WHERE message = :message',
            ['message' => 'sw-finance.transfer.notification.payoutFailed'],
        ));
    }

    public function testApplicantCanCorrectTheRecipientAfterAConfirmedFailure(): void
    {
        $kernel = static::getContainer();
        $source = new AdminApiSource($this->reviewerId);
        $source->setPermissions(['payment_transfer:create']);
        $applicant = Context::createDefaultContext($source);
        $transfers = $kernel->get(PaymentTransferService::class);
        $view = $kernel->get(PaymentTransferApprovalView::class);
        $attempted = $this->claimApprovedTransfer();
        static::assertFalse($view->detail($attempted, $applicant)['canReapply']);

        $transfers->markFailed($attempted, 'PAYEE_NOT_EXIST', 'Unknown recipient');
        $failed = $transfers->getById($attempted->id);
        static::assertTrue($view->detail($failed, $applicant)['canReapply']);
        $booking = $this->reapplicationBooking($failed);
        $draft = $this->correctedDraft($failed);
        $replacement = $booking->reapply($failed->id, $draft, $applicant);
        static::assertFalse($replacement['replayed']);
        $new = $replacement['transfer'];
        static::assertNotSame($failed->recipientId, $new->recipientId);
        static::assertSame(0, $new->submitAttempts);
        $approval = $view->detail($new, $applicant);
        static::assertSame('pending', $approval['status']);
        static::assertNotSame($this->request->getInstanceId(), $approval['instanceId']);
        static::assertSame($failed->id, $approval['previousTransfer']['id']);

        $retry = $booking->reapply($failed->id, $draft, $applicant);
        static::assertTrue($retry['replayed']);
        static::assertSame($new->id, $retry['transfer']->id);
        $original = $transfers->getById($failed->id);
        static::assertSame('PAYEE_NOT_EXIST', $original->failureCode);
        static::assertSame($failed->recipientId, $original->recipientId);
        static::assertSame(1, $original->submitAttempts);
    }

    public function testReplacementRequiresFreshApprovalAndPaysTheCorrectedRecipientOnce(): void
    {
        $kernel = static::getContainer();
        $transfers = $kernel->get(PaymentTransferService::class);
        $original = $this->claimApprovedTransfer();
        $transfers->markFailed($original, 'PAYEE_NOT_EXIST', 'Unknown recipient');
        $draft = $this->correctedDraft($original);
        $source = new AdminApiSource($this->reviewerId);
        $source->setPermissions(['payment_transfer:create']);
        $applicant = Context::createDefaultContext($source);
        $booking = $this->reapplicationBooking($original);
        $replacement = $booking->reapply($original->id, $draft, $applicant)['transfer'];
        $app = $kernel->get(PaymentTransferBooking::class)->resolveApp($replacement->paymentAppId);

        $cipher = $kernel->get(PaymentCredentialCipher::class);
        $gateway = static::createMock(GatewayInterface::class);
        $gateway->expects($this->once())->method('execute')->willReturnCallback(static function (PaymentTransferRequest $request) use ($replacement, $draft, $cipher): void {
            static::assertSame($replacement->id, $request->transfer->id);
            static::assertSame($replacement->recipientId, $request->recipient->id);
            static::assertSame($draft->outNo, $request->transfer->outNo);
            static::assertSame($draft->amount, $request->transfer->amount);
            static::assertSame($draft->currency, $request->transfer->currency);
            static::assertSame($draft->identityValue, $cipher->decryptValue($request->recipient->identityValue));
            $model = $request->getModel();
            static::assertInstanceOf(PaymentGatewayModel::class, $model);
            $model->offsetSet(PaymentGatewayModel::RESULT, new TransferResult(TransferResult::STATE_SUCCEEDED, 'corrected-payout'));
        });
        $submitter = $this->submitter($gateway);
        try {
            $submitter->submit($app, $replacement);
            static::fail('The original approval must not authorize the replacement payout.');
        } catch (PaymentTransferApprovalException $exception) {
            static::assertEquals(PaymentTransferApprovalException::blocked('pending'), $exception);
        }

        static::assertSame(0, $transfers->getById($replacement->id)->submitAttempts);
        $system = Context::createDefaultContext();
        $request = $this->runtime->get(ApprovalRequestService::class)->find(PaymentTransferApprovalRequestService::BUSINESS_TYPE, $replacement->id, 1, $applicant);
        static::assertNotNull($request);
        $result = $this->complete(ApprovalOutcome::Approved, $request->getInstanceId());
        $kernel->get(PaymentTransferApprovalResultHandler::class)->handle($result, $request, $system);
        $submitter->submit($app, $replacement);

        $paid = $transfers->getById($replacement->id);
        static::assertSame(PaymentTransferStates::STATE_SUCCEEDED, $paid->statusMachineState?->getTechnicalName());
        static::assertSame('corrected-payout', $paid->providerRef);
        try {
            // A second submitter may already have loaded the transfer before the first payout.
            $submitter->submit($app, $replacement);
            static::fail('A paid transfer must not reach the channel again.');
        } catch (PaymentTransferException $exception) {
            static::assertSame(PaymentTransferException::TRANSFER_ALREADY_FINALIZED, $exception->getErrorCode());
        }

        static::assertSame(1, $transfers->getById($paid->id)->submitAttempts);
        $failed = $transfers->getById($original->id);
        static::assertSame(PaymentTransferStates::STATE_FAILED, $failed->statusMachineState?->getTechnicalName());
        static::assertSame('PAYEE_NOT_EXIST', $failed->failureCode);
        static::assertSame('Unknown recipient', $failed->failureReason);
        static::assertSame(1, $failed->submitAttempts);
    }

    public function testPendingApprovalDoesNotClaimAnAttempt(): void
    {
        $this->assertClaimBlocked('pending');
    }

    public function testTransferredPreliminaryApprovalRestoresTheTaskBeforePayoutCanProceed(): void
    {
        $permissions = [ApprovalInstanceService::DECIDE_PRIVILEGE, 'approval_flow:access'];
        $user = TestUser::createNewTestUser($this->connection, $permissions);
        $source = new AdminApiSource($user->getUserId());
        $source->setPermissions($permissions);
        $signer = Context::createDefaultContext($source);
        $recipient = TestUser::createNewTestUser($this->connection, $permissions);
        $recipientSource = new AdminApiSource($recipient->getUserId());
        $recipientSource->setPermissions($permissions);
        $recipientContext = Context::createDefaultContext($recipientSource);
        $system = Context::createDefaultContext();
        $instanceId = $this->request->getInstanceId();
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $original = $this->pendingReview();
        $instances->addSign($instanceId, $original['taskId'], Uuid::randomHex(), 2, $user->getUserId(), 'Check the recipient.', $this->reviewerContext());

        $this->assertClaimBlocked('pending');
        $preliminary = $this->pendingReview();
        static::assertNotSame($original['taskId'], $preliminary['taskId']);
        $instances->transferTask($instanceId, $preliminary['taskId'], Uuid::randomHex(), 3, $recipient->getUserId(), 'Handover.', $signer);
        $replacement = $this->pendingReview();
        static::assertNotSame($preliminary['taskId'], $replacement['taskId']);
        $instances->decide($instanceId, $replacement['taskId'], Uuid::randomHex(), 4, ApprovalOutcome::Approved, '', $recipientContext);
        static::assertSame($original, $this->pendingReview());
        $this->assertClaimBlocked('pending');

        $instances->decide($instanceId, $original['taskId'], Uuid::randomHex(), 5, ApprovalOutcome::Approved, '', $this->reviewerContext());
        $instances->progress($instanceId, $original['executionId'], Uuid::randomHex(), 6, $system);
        $this->assertClaimBlocked('pending');
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($this->approvalResult(), $this->request, $system);
        static::getContainer()->get(PaymentTransferResultBooker::class)->claim($this->transfer);

        static::assertSame(1, static::getContainer()->get(PaymentTransferService::class)->getById($this->transfer->id)->submitAttempts);
    }

    public function testPayoutWaitsForAFollowUpApprovalEvenAfterTheOriginalOpinionIsRecorded(): void
    {
        $permissions = [ApprovalInstanceService::DECIDE_PRIVILEGE, 'approval_flow:access'];
        $user = TestUser::createNewTestUser($this->connection, $permissions);
        $source = new AdminApiSource($user->getUserId());
        $source->setPermissions($permissions);
        $signer = Context::createDefaultContext($source);
        $system = Context::createDefaultContext();
        $instanceId = $this->request->getInstanceId();
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $original = $this->pendingReview();
        $instances->approveAndAddSign($instanceId, $original['taskId'], Uuid::randomHex(), 2, $user->getUserId(), 'Verify the recipient after my approval.', $this->reviewerContext());

        $this->assertClaimBlocked('pending');
        $additional = $this->pendingReview();
        static::assertNotSame($original['taskId'], $additional['taskId']);
        static::assertSame($original['executionId'], $additional['executionId']);

        $instances->decide($instanceId, $additional['taskId'], Uuid::randomHex(), 3, ApprovalOutcome::Approved, '', $signer);
        $instances->progress($instanceId, $additional['executionId'], Uuid::randomHex(), 4, $system);
        $this->assertClaimBlocked('pending');
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($this->approvalResult(), $this->request, $system);
        static::getContainer()->get(PaymentTransferResultBooker::class)->claim($this->transfer);

        static::assertSame(1, static::getContainer()->get(PaymentTransferService::class)->getById($this->transfer->id)->submitAttempts);
    }

    public function testWithdrawalCancelsBothTasksDuringPreliminaryReview(): void
    {
        $signer = TestUser::createNewTestUser($this->connection, [ApprovalInstanceService::DECIDE_PRIVILEGE, 'approval_flow:access']);
        $instanceId = $this->request->getInstanceId();
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $original = $this->pendingReview();
        $instances->addSign($instanceId, $original['taskId'], Uuid::randomHex(), 2, $signer->getUserId(), 'Check the recipient.', $this->reviewerContext());

        $kernel = static::getContainer();
        $queries = $kernel->get(ApprovalRequestQuery::class);
        static::assertNull($queries->detail($this->request->getId(), $this->reviewerContext())['withdrawalAction']);
        $source = new AdminApiSource($this->request->getInitiatorId());
        $source->setPermissions(['payment_transfer:create', 'approval_flow:access']);
        $applicant = Context::createDefaultContext($source);
        $detail = $queries->detail($this->request->getId(), $applicant);
        static::assertSame('payment/transfers/' . $this->transfer->id . '/approval/cancel', $detail['withdrawalAction']['path'] ?? null);
        $approvals = $kernel->get(PaymentTransferApprovalService::class);
        $approvals->cancel($this->transfer->id, 'Cancel the transfer.', $applicant);
        $approvals->cancel($this->transfer->id, 'Cancel the transfer.', $applicant);
        $detail = $queries->detail($this->request->getId(), $applicant);
        static::assertNull($detail['withdrawalAction']);
        static::assertSame('Cancel the transfer.', $detail['withdrawal']['reason'] ?? null);
        static::assertSame(PaymentTransferStates::STATE_CANCELED, $kernel->get(PaymentTransferService::class)->getById($this->transfer->id)->statusMachineState?->getTechnicalName());

        $statuses = $this->connection->fetchFirstColumn('SELECT status FROM approval_flow_task WHERE execution_id = :id', ['id' => Uuid::fromHexToBytes($original['executionId'])]);
        static::assertSame(['cancelled', 'cancelled'], $statuses);
    }

    public function testOverdueTransferApprovalRemindsOnlyTheCurrentAssigneeOnce(): void
    {
        $permissions = [ApprovalInstanceService::DECIDE_PRIVILEGE, 'approval_flow:access'];
        $recipient = TestUser::createNewTestUser($this->connection, $permissions);
        $source = new AdminApiSource($recipient->getUserId());
        $source->setPermissions($permissions);
        $recipientContext = Context::createDefaultContext($source);
        $outsider = new AdminApiSource(Uuid::randomHex());
        $outsider->setIsAdmin(true);

        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(GraphFixture::json()));
        $graph->nodes[1]->config->timeout = ['minutes' => 5, 'policy' => 'core:notify'];
        $this->submitTransfer(json_encode($graph, \JSON_THROW_ON_ERROR), 1);
        $instanceId = $this->request->getInstanceId();
        $original = $this->pendingReview();
        $container = static::getContainer();
        $handler = $this->runtime->get(RemindOverdueApprovalsTaskHandler::class);
        $notifications = $container->get(NotificationService::class);
        $handler->run();
        static::assertCount(0, $notifications->getNotifications($recipientContext, 10, null)['notifications']);

        $reviewer = new AdminApiSource($this->reviewerId);
        $reviewer->setPermissions($permissions);
        $assigned = $notifications->getNotifications(Context::createDefaultContext($reviewer), 10, null)['notifications']
            ->filter(fn (NotificationEntity $notice): bool => ($notice->getActions()[0]['route']['params']['id'] ?? null) === $this->request->getId());
        static::assertCount(1, $assigned);
        static::assertSame('sw-approval-flow.notification.assigned', $assigned->first()?->getMessage());
        static::assertSame($original['taskId'], $assigned->first()->getActions()[0]['route']['params']['taskId'] ?? null);

        $this->connection->update('approval_flow_task', ['due_at' => '2020-01-01 00:00:00.000'], ['id' => Uuid::fromHexToBytes($original['taskId'])]);
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $commandId = Uuid::randomHex();
        $instances->transferTask($instanceId, $original['taskId'], $commandId, 2, $recipient->getUserId(), 'Handover.', $this->reviewerContext());
        $instances->transferTask($instanceId, $original['taskId'], $commandId, 2, $recipient->getUserId(), 'Handover.', $this->reviewerContext());
        $replacement = $this->pendingReview();
        $handler->run();
        $received = $notifications->getNotifications($recipientContext, 10, null)['notifications'];
        static::assertCount(1, $received);
        $assignment = $received->first();
        static::assertNotNull($assignment);
        static::assertSame('sw-approval-flow.notification.assigned', $assignment->getMessage());
        static::assertEquals([
            'name' => 'sw.approval.flow.detail',
            'params' => ['id' => $this->request->getId(), 'taskId' => $replacement['taskId']],
        ], $assignment->getActions()[0]['route'] ?? null);

        $this->connection->update('approval_flow_task', ['due_at' => '2020-01-01 00:00:00.000'], ['id' => Uuid::fromHexToBytes($replacement['taskId'])]);
        $handler->run();
        $handler->run();

        $received = $notifications->getNotifications($recipientContext, 10, null)['notifications'];
        static::assertCount(2, $received);
        $reminders = $received->filter(static fn (NotificationEntity $notice): bool => $notice->getMessage() === 'sw-approval-flow.notification.overdue');
        static::assertCount(1, $reminders);
        static::assertEquals($assignment->getActions(), $reminders->first()?->getActions());
        static::assertCount(0, $notifications->getNotifications(Context::createDefaultContext($outsider), 10, null)['notifications']);
        static::assertSame(0, (int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM notification WHERE recipient_user_id = :user AND message = :message',
            ['user' => Uuid::fromHexToBytes($this->reviewerId), 'message' => 'sw-approval-flow.notification.overdue'],
        ));
        $this->assertClaimBlocked('pending');
        $instances->decide($instanceId, $replacement['taskId'], Uuid::randomHex(), 3, ApprovalOutcome::Approved, '', $recipientContext);

        $this->connection->update('approval_flow_task', ['timeout_handled_at' => null], [
            'id' => Uuid::fromHexToBytes($replacement['taskId']),
        ]);
        $handler->run();
        static::assertCount(2, $notifications->getNotifications($recipientContext, 10, null)['notifications']);
    }

    public function testSubflowReminderWaitsForItsPublishedHandlerToBeRestored(): void
    {
        $kernel = static::getContainer();
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(str_replace('finance-user', $this->reviewerId, GraphFixture::json())));
        $graph->nodes[1]->config->timeout = ['minutes' => 5, 'policy' => ApprovalTaskNotifier::TYPE];
        $child = ApprovalRuntimeFixture::publish($kernel, $this->runtime, json_encode($graph, \JSON_THROW_ON_ERROR));
        $this->submitTransfer($this->graphWithFinancialReview($child), 1);
        $task = ['id' => Uuid::fromHexToBytes($this->pendingReview()['taskId'])];
        $this->connection->update('approval_flow_task', ['due_at' => '2020-01-01 00:00:00.000'], $task);

        $changed = ApprovalRuntimeFixture::container(
            $kernel,
            PublicationFixture::writeManifest($this->filesystem, $this->directory, [RetryingReminderPolicy::class]),
            static function (ContainerBuilder $container): void {
                $container->getDefinition(ApprovalTaskNotifier::class)->clearTag('approval_flow.timeout_policy');
                $container->register(RetryingReminderPolicy::class)
                    ->setArguments([new Reference(ApprovalTaskNotifier::class)])
                    ->setPublic(true)
                    ->addTag('approval_flow.timeout_policy', ['type' => ApprovalTaskNotifier::TYPE]);
            },
        );
        $changed->get(RemindOverdueApprovalsTaskHandler::class)->run();

        $replacement = $changed->get(RetryingReminderPolicy::class);
        static::assertInstanceOf(RetryingReminderPolicy::class, $replacement);
        static::assertSame(0, $replacement->attempts);
        static::assertNull($this->connection->fetchOne('SELECT timeout_handled_at FROM approval_flow_task WHERE id = :id', $task));

        $handler = $this->runtime->get(RemindOverdueApprovalsTaskHandler::class);
        $handler->run();
        $handler->run();

        static::assertIsString($this->connection->fetchOne('SELECT timeout_handled_at FROM approval_flow_task WHERE id = :id', $task));
        static::assertSame(1, (int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM notification WHERE recipient_user_id = :user AND message = :message',
            ['user' => Uuid::fromHexToBytes($this->reviewerId), 'message' => 'sw-approval-flow.notification.overdue'],
        ));
    }

    public function testATaggedTimeoutPolicyCanRetryWithoutDuplicatingADelivery(): void
    {
        $kernel = static::getContainer();
        $this->runtime = ApprovalRuntimeFixture::container(
            $kernel,
            PublicationFixture::writeManifest($this->filesystem, $this->directory, [RetryingReminderPolicy::class]),
            static function (ContainerBuilder $container): void {
                $container->register(RetryingReminderPolicy::class)
                    ->setArguments([new Reference(ApprovalTaskNotifier::class)])
                    ->setPublic(true)
                    ->addTag('approval_flow.timeout_policy', ['type' => 'example:reminder']);
                $container->getDefinition(ApprovalDesignCatalog::class)->setPublic(true);
            },
        );
        $catalog = $this->runtime->get(ApprovalDesignCatalog::class)->read();
        $options = array_column($catalog['timeoutPolicies'], null, 'type');
        $selected = $options['example:reminder'];
        static::assertSame('sw-approval-flow.designer.timeoutPolicy.example.reminder', $selected['labelSnippet']);
        static::assertArrayHasKey('core:notify', $options);

        $policy = $this->runtime->get(RetryingReminderPolicy::class);
        static::assertInstanceOf(RetryingReminderPolicy::class, $policy);
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(GraphFixture::json()));
        $graph->nodes[1]->config->timeout = ['minutes' => 5, 'policy' => $selected['type']];
        $this->submitTransfer(json_encode($graph, \JSON_THROW_ON_ERROR), 1);
        $this->connection->update('approval_flow_task', ['due_at' => '2020-01-01 00:00:00.000'], [
            'id' => Uuid::fromHexToBytes($this->pendingReview()['taskId']),
        ]);
        $handler = $this->runtime->get(RemindOverdueApprovalsTaskHandler::class);
        $count = fn (): int => (int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM notification WHERE recipient_user_id = :user AND message = :message',
            ['user' => Uuid::fromHexToBytes($this->reviewerId), 'message' => 'sw-approval-flow.notification.overdue'],
        );

        $handler->run();
        static::assertSame(1, $policy->attempts);
        static::assertSame(0, $count());

        $handler->run();
        $handler->run();
        static::assertSame(2, $policy->attempts);
        static::assertSame(1, $count());
    }

    public function testTransferringATaskKeepsPayoutBlockedUntilTheRecipientApproves(): void
    {
        $permissions = [ApprovalInstanceService::DECIDE_PRIVILEGE, 'approval_flow:access'];
        $user = TestUser::createNewTestUser($this->connection, $permissions);
        $source = new AdminApiSource($user->getUserId());
        $source->setPermissions($permissions);
        $recipient = Context::createDefaultContext($source);
        $system = Context::createDefaultContext();
        $instanceId = $this->request->getInstanceId();
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $original = $this->pendingReview();
        $instances->transferTask($instanceId, $original['taskId'], Uuid::randomHex(), 2, $user->getUserId(), 'Handover.', $this->reviewerContext());

        $this->assertClaimBlocked('pending');
        $replacement = $this->pendingReview();
        static::assertNotSame($original['taskId'], $replacement['taskId']);
        static::assertSame($original['executionId'], $replacement['executionId']);
        $instances->decide($instanceId, $replacement['taskId'], Uuid::randomHex(), 3, ApprovalOutcome::Approved, '', $recipient);
        $instances->progress($instanceId, $replacement['executionId'], Uuid::randomHex(), 4, $system);
        $this->assertClaimBlocked('pending');

        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($this->approvalResult(), $this->request, $system);
        static::getContainer()->get(PaymentTransferResultBooker::class)->claim($this->transfer);

        static::assertSame(1, static::getContainer()->get(PaymentTransferService::class)->getById($this->transfer->id)->submitAttempts);
    }

    public function testReturnedTransferCannotClaimAPayoutUntilTheReopenedReviewsPass(): void
    {
        $this->submitTransfer($this->graphWithFinalReview($this->reviewerId), 1);

        $instanceId = $this->request->getInstanceId();
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $reviewer = $this->reviewerContext();
        $system = Context::createDefaultContext();
        $first = $this->pendingReview();
        $instances->decide($instanceId, $first['taskId'], Uuid::randomHex(), 2, ApprovalOutcome::Approved, '', $reviewer);
        $instances->progress($instanceId, $first['executionId'], Uuid::randomHex(), 3, $system);
        $final = $this->pendingReview();
        $instances->returnApproval($instanceId, $final['taskId'], Uuid::randomHex(), 4, $first['executionId'], 'Check the recipient again.', $reviewer);

        $this->assertClaimBlocked('pending');

        $reopened = $this->pendingReview();
        $instances->decide($instanceId, $reopened['taskId'], Uuid::randomHex(), 5, ApprovalOutcome::Approved, '', $reviewer);
        $instances->progress($instanceId, $reopened['executionId'], Uuid::randomHex(), 6, $system);
        $this->assertClaimBlocked('pending');
        $final = $this->pendingReview();
        $instances->decide($instanceId, $final['taskId'], Uuid::randomHex(), 7, ApprovalOutcome::Approved, '', $reviewer);
        $instances->progress($instanceId, $final['executionId'], Uuid::randomHex(), 8, $system);
        $this->assertClaimBlocked('pending');

        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($this->approvalResult(), $this->request, $system);
        static::getContainer()->get(PaymentTransferResultBooker::class)->claim($this->transfer);

        static::assertSame(1, static::getContainer()->get(PaymentTransferService::class)->getById($this->transfer->id)->submitAttempts);
    }

    public function testFinancialReviewSubflowReturnsToTheFinalTransferApprovalOnce(): void
    {
        $system = Context::createDefaultContext();
        $drafts = $this->runtime->get(ApprovalDraftService::class);
        $releases = $this->runtime->get(ApprovalReleaseService::class);
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(str_replace('finance-user', $this->reviewerId, GraphFixture::json())));
        $draft = $drafts->create('Financial review', json_encode($graph, \JSON_THROW_ON_ERROR), $system);
        $child = $releases->publish($draft->definitionId, $draft->revision, $releases->preview($draft, $draft->revision), $system);
        $graph->nodes[2]->config->outcome = 'rejected';
        $revision = $drafts->save($draft->definitionId, $draft->revision, json_encode($graph, \JSON_THROW_ON_ERROR), $system);
        $replacement = $releases->publish($revision->definitionId, $revision->revision, $releases->preview($revision, $revision->revision), $system);
        static::assertNotSame($child->id, $replacement->id);
        $this->submitTransfer($this->graphWithFinancialReview($child->id), 1);

        $instanceId = $this->request->getInstanceId();
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $reviewer = $this->reviewerContext();
        $financialReview = $this->pendingReview();
        $this->assertClaimBlocked('pending');

        $instances->decide($instanceId, $financialReview['taskId'], Uuid::randomHex(), 2, ApprovalOutcome::Approved, '', $reviewer);
        $commandId = $financialReview['executionId'];
        EventHookDispatcher::fromContainer(static::getContainer())->on('approval_flow_task.written', static function (): void {
            throw new \RuntimeException('Final review could not be saved.');
        }, once: true);
        try {
            $instances->progress($instanceId, $financialReview['executionId'], $commandId, 3, $system);
            static::fail('The subflow return must roll back when the final review cannot be saved.');
        } catch (\RuntimeException $exception) {
            static::assertSame('Final review could not be saved.', $exception->getMessage());
        }

        $instances->progress($instanceId, $financialReview['executionId'], $commandId, 3, $system);
        $finalApproval = $this->pendingReview();
        static::assertNotSame($financialReview, $finalApproval);
        static::assertSame([], $instances->returnTargets($instanceId, $finalApproval['taskId'], $reviewer));

        $instances->progress($instanceId, $financialReview['executionId'], $commandId, 3, $system);
        static::assertSame($finalApproval, $this->pendingReview());
        $criteria = (new Criteria())->addFilter(new EqualsFilter('instanceId', $instanceId));
        static::assertNull(static::getContainer()->get('approval_flow_result.repository')->search($criteria, $system)->first());
        $this->assertClaimBlocked('pending');

        $instances->decide($instanceId, $finalApproval['taskId'], Uuid::randomHex(), 4, ApprovalOutcome::Approved, '', $reviewer);
        $instances->progress($instanceId, $finalApproval['executionId'], $finalApproval['executionId'], 5, $system);
        $result = $this->approvalResult();
        static::assertNotSame($child->id, $result->releaseId);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, $system);
        static::getContainer()->get(PaymentTransferResultBooker::class)->claim($this->transfer);

        static::assertSame(1, static::getContainer()->get(PaymentTransferService::class)->getById($this->transfer->id)->submitAttempts);
    }

    public function testRejectedFinancialReviewBlocksTheTransfer(): void
    {
        $system = Context::createDefaultContext();
        $child = ApprovalRuntimeFixture::publish(static::getContainer(), $this->runtime, str_replace('finance-user', $this->reviewerId, GraphFixture::json()));
        $this->submitTransfer($this->graphWithFinancialReview($child), 1);

        $result = $this->complete(ApprovalOutcome::Rejected);

        static::assertSame(ApprovalOutcome::Rejected, $result->outcome);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, $system);
        $this->assertClaimBlocked('rejected');
    }

    public function testTheFinancialReviewReleaseMustExistBeforePublishing(): void
    {
        $releaseId = Uuid::randomHex();
        $draft = $this->runtime->get(ApprovalDraftService::class)->create('Transfer approval', $this->graphWithFinancialReview($releaseId), Context::createDefaultContext());
        $publisher = $this->runtime->get(ApprovalReleaseService::class);

        $this->expectExceptionObject(ApprovalFlowException::releaseNotFound($releaseId));
        $publisher->preview($draft, $draft->revision);
    }

    public function testTransferBindingRejectsEditableFieldsInFinancialReview(): void
    {
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(str_replace('finance-user', $this->reviewerId, GraphFixture::json())));
        $graph->nodes[1]->config->fields = [(object) ['field' => 'form.amount', 'access' => 'editable', 'required' => false]];
        $child = ApprovalRuntimeFixture::publish(static::getContainer(), $this->runtime, json_encode($graph, \JSON_THROW_ON_ERROR));

        $this->expectExceptionObject(PaymentTransferApprovalException::blocked('transfer_form_must_be_read_only'));
        $this->submitTransfer($this->graphWithFinancialReview($child), 1);
    }

    public function testCopyDeliversAuthorizedFieldsOnceWithoutWaitingForAReview(): void
    {
        $user = TestUser::createNewTestUser($this->connection, ['approval_flow:access']);
        $recipient = $user->getUserId();
        $source = new AdminApiSource($recipient);
        $source->setPermissions(['approval_flow:access']);
        $viewer = Context::createDefaultContext($source);
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph($this->graphWithFinalReview($recipient)));
        $copy = $graph->nodes[3];
        $copy->type = 'core:copy';
        $copy->config = (object) [
            'recipientIds' => [$recipient],
            'fields' => [(object) ['field' => 'form.amount', 'access' => 'readOnly', 'required' => false]],
        ];
        $this->submitTransfer(json_encode($graph, \JSON_THROW_ON_ERROR), 1);

        $query = static::getContainer()->get(ApprovalRequestQuery::class);
        $requestId = $this->request->getId();
        $instanceId = $this->request->getInstanceId();
        static::assertSame(0, $query->search(ApprovalCopyDelivery::VIEW, 1, 0, null, $viewer)['meta']['total']);
        try {
            $query->detail($requestId, $viewer);
            static::fail('The recipient must not see the request before delivery.');
        } catch (ApprovalFlowException $exception) {
            static::assertSame(ApprovalFlowException::requestNotFound($requestId)->getErrorCode(), $exception->getErrorCode());
        }

        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $review = $this->pendingReview();
        $decision = $instances->decide($instanceId, $review['taskId'], Uuid::randomHex(), 2, ApprovalOutcome::Approved, '', $this->reviewerContext());
        $command = Uuid::randomHex();
        $system = Context::createDefaultContext();
        EventHookDispatcher::fromContainer(static::getContainer())->on(ApprovalNodeEnteredEvent::class, static function (ApprovalNodeEnteredEvent $event): void {
            throw new \RuntimeException('Extension failed after entering ' . $event->type);
        }, once: true);
        try {
            $instances->progress($instanceId, $review['executionId'], $command, $decision->aggregateVersion, $system);
            static::fail('The failed entry must roll back its delivery and progression.');
        } catch (\RuntimeException $exception) {
            static::assertSame('Extension failed after entering ' . CopyNodeConfiguration::TYPE, $exception->getMessage());
        }
        static::assertSame([], $query->search(ApprovalCopyDelivery::VIEW, 1, 0, null, $viewer)['data']);
        $notifications = static::getContainer()->get(NotificationService::class);
        static::assertCount(0, $notifications->getNotifications($viewer, 100, null)['notifications']);
        $instances->progress($instanceId, $review['executionId'], $command, $decision->aggregateVersion, $system);
        $instances->progress($instanceId, $review['executionId'], $command, $decision->aggregateVersion, $system);
        static::assertSame(ApprovalOutcome::Approved, $this->approvalResult()->outcome);
        static::assertSame([$requestId], array_column($query->search(ApprovalCopyDelivery::VIEW, 1, 0, null, $viewer)['data'], 'id'));
        static::assertSame([], $this->pendingRequestIds($viewer));
        static::assertSame(0, $query->search(ApprovalRequestView::Done, 1, 0, null, $viewer)['meta']['total']);
        $detail = $query->detail($requestId, $viewer);
        static::assertSame(['amount' => $this->transfer->amount], get_object_vars($detail['form']));
        static::assertSame(['form.amount'], array_keys(get_object_vars($detail['formLabels'])));
        static::assertCount(1, $detail['tasks']);
        static::assertCount(1, $detail['decisions']);
        $copies = $notifications->getNotifications($viewer, 100, null)['notifications']->filterByProperty('message', 'sw-approval-flow.notification.copied');
        static::assertCount(1, $copies);
        static::assertSame($requestId, $copies->first()?->getActions()[0]['route']['params']['id'] ?? null);
    }

    public function testFinancialReviewerSeesTheCalledReleaseFieldRules(): void
    {
        $reviewerId = TestUser::createNewTestUser($this->connection)->getUserId();
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(str_replace('finance-user', $reviewerId, GraphFixture::json())));
        $graph->nodes[1]->config->fields = [(object) ['field' => 'form.amount', 'access' => 'readOnly', 'required' => false]];
        $child = ApprovalRuntimeFixture::publish(static::getContainer(), $this->runtime, json_encode($graph, \JSON_THROW_ON_ERROR));
        $parent = GraphFixture::codec()->decodeWritable(new DraftGraph($this->graphWithFinancialReview($child)));
        // Both releases use the node ID "review", but the called reviewer has no assignment in the parent graph.
        $parent->nodes[1]->config->fields = [(object) ['field' => 'form.currency', 'access' => 'readOnly', 'required' => false]];
        $this->submitTransfer(json_encode($parent, \JSON_THROW_ON_ERROR), 1);

        $detail = static::getContainer()->get(ApprovalRequestQuery::class)->detail(
            $this->request->getId(),
            Context::createDefaultContext(new AdminApiSource($reviewerId)),
        );

        static::assertSame(['amount' => $this->transfer->amount], get_object_vars($detail['form']));
    }

    public function testACompletedApprovalWaitsForBusinessDelivery(): void
    {
        $this->complete(ApprovalOutcome::Approved);

        $this->assertClaimBlocked('pending');
    }

    public function testARejectedBusinessDecisionDoesNotClaimAnAttempt(): void
    {
        $result = $this->complete(ApprovalOutcome::Rejected);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, Context::createDefaultContext());

        $this->assertClaimBlocked('rejected');
    }

    public function testTheClaimRechecksBusinessFactsAfterPreflight(): void
    {
        $result = $this->complete(ApprovalOutcome::Approved);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, Context::createDefaultContext());
        static::getContainer()->get(PaymentTransferApprovalService::class)->assertApproved($this->transfer);
        static::getContainer()->get('payment_transfer.repository')->update([['id' => $this->transfer->id, 'metadata' => ['note' => 'Changed after preflight']]], Context::createDefaultContext());

        $this->assertClaimBlocked('changed_transfer');
    }

    public function testAChangedRecipientCannotUseAnEarlierApproval(): void
    {
        $result = $this->complete(ApprovalOutcome::Approved);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, Context::createDefaultContext());
        $identity = static::getContainer()->get(PaymentCredentialCipher::class)->encryptValue('another-recipient');
        static::getContainer()->get('payment_transfer_recipient.repository')->update([['id' => $this->transfer->recipientId, 'identityValue' => $identity]], Context::createDefaultContext());

        $this->assertClaimBlocked('changed_transfer');
    }

    public function testADisabledAccountCannotUseAnEarlierApproval(): void
    {
        $result = $this->complete(ApprovalOutcome::Approved);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, Context::createDefaultContext());
        static::getContainer()->get('payment_account.repository')->update([['id' => $this->transfer->accountId, 'active' => false]], Context::createDefaultContext());

        $this->assertClaimBlocked('payment_account_unavailable');
    }

    #[DataProvider('changedOutgoingInputs')]
    public function testOutgoingInputsMustMatchTheApproval(string $field, mixed $value): void
    {
        $result = $this->complete(ApprovalOutcome::Approved);
        static::getContainer()->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, Context::createDefaultContext());
        $this->transfer->assign([$field => $value]);

        $this->assertClaimBlocked('changed_transfer');
    }

    public static function changedOutgoingInputs(): iterable
    {
        yield 'amount' => ['amount', 101];
        yield 'currency' => ['currency', 'USD'];
        yield 'recipient' => ['recipientId', Uuid::randomHex()];
        yield 'merchant account' => ['accountId', Uuid::randomHex()];
        yield 'application' => ['paymentAppId', Uuid::randomHex()];
        yield 'business reference' => ['outNo', 'another-transfer'];
        yield 'provider' => ['provider', 'wechat'];
        yield 'channel' => ['channel', 'another-product'];
        yield 'channel parameters' => ['channelParams', ['remark' => 'another-purpose']];
        yield 'reason' => ['metadata', ['note' => 'another-purpose']];
    }

    private function claimApprovedTransfer(): PaymentTransferEntity
    {
        $kernel = static::getContainer();
        $result = $this->complete(ApprovalOutcome::Approved);
        $kernel->get(PaymentTransferApprovalResultHandler::class)->handle($result, $this->request, Context::createDefaultContext());
        $kernel->get(PaymentTransferResultBooker::class)->claim($this->transfer);

        return $kernel->get(PaymentTransferService::class)->getById($this->transfer->id);
    }

    private function reapplicationBooking(PaymentTransferEntity $transfer): PaymentTransferApprovalBooking
    {
        $kernel = static::getContainer();
        $system = Context::createDefaultContext();
        $kernel->get('payment_app_account.repository')->create([[
            'paymentAppId' => $transfer->paymentAppId, 'accountId' => $transfer->accountId, 'enabled' => true, 'position' => 0,
        ]], $system);
        $kernel->get('payment_app_channel.repository')->create([[
            'paymentAppId' => $transfer->paymentAppId, 'channelTechnicalName' => $transfer->channel, 'enabled' => true,
        ]], $system);
        $store = $kernel->get(PaymentTransferApprovalRequestStore::class);

        return new PaymentTransferApprovalBooking(
            $this->connection,
            $kernel->get(ApprovalBindingStore::class),
            $kernel->get(PaymentTransferBooking::class),
            $store,
            new PaymentTransferApprovalRequestService($store, $this->runtime->get(ApprovalRequestService::class), $kernel->get(PaymentTransferPresenter::class)),
            $kernel->get(PaymentTransferService::class),
        );
    }

    private function correctedDraft(PaymentTransferEntity $transfer): PaymentTransferDraft
    {
        return new PaymentTransferDraft(
            paymentAppId: $transfer->paymentAppId,
            provider: $transfer->provider,
            channel: $transfer->channel,
            identityType: 'alipay_logon_id',
            identityValue: 'corrected@example.test',
            holderName: 'Corrected recipient',
            amount: $transfer->amount,
            currency: $transfer->currency,
            outNo: 'corrected123',
            accountId: $transfer->accountId,
        );
    }

    private function assertClaimBlocked(string $reason, ?PaymentTransferEntity $transfer = null): void
    {
        $transfer ??= $this->transfer;
        try {
            static::getContainer()->get(PaymentTransferResultBooker::class)->claim($transfer);
            static::fail('The transfer must not acquire a payout attempt.');
        } catch (PaymentTransferApprovalException $exception) {
            static::assertEquals(PaymentTransferApprovalException::blocked($reason), $exception);
        }

        static::assertSame(0, static::getContainer()->get(PaymentTransferService::class)->getById($transfer->id)->submitAttempts);
    }

    private function submitter(GatewayInterface $gateway): PaymentTransferSubmitter
    {
        return new PaymentTransferSubmitter($this->transferResolver($gateway), static::getContainer()->get(PaymentTransferResultBooker::class), static::getContainer()->get(PaymentTransferApprovalService::class));
    }

    private function transferResolver(GatewayInterface $gateway): PaymentConfigResolver
    {
        $factory = static::createStub(PaymentGatewayFactory::class);
        $factory->method('createForPayment')->willReturn($gateway);
        $alipay = static::getContainer()->get(PaymentProviderRegistry::class)->get('alipay');
        $provider = new PaymentProvider(
            $alipay->technicalName,
            $alipay->label,
            $alipay->credentials,
            $alipay->products,
            $factory,
            $alipay->notificationExtractor,
            capabilities: $alipay->capabilities,
            transferRules: $alipay->transferRules,
        );
        $resolver = static::createStub(PaymentConfigResolver::class);
        $resolver->method('resolveForTransfer')->willReturn(new ResolvedPaymentConfig($provider, $alipay->products['alipay_h5'], [], [], [], [], $this->transfer->accountId));

        return $resolver;
    }

    private function submitTransfer(string $graph, int $bindingVersion = 0): void
    {
        $kernel = static::getContainer();
        $system = Context::createDefaultContext();
        $releaseId = ApprovalRuntimeFixture::publish($kernel, $this->runtime, str_replace('finance-user', $this->reviewerId, $graph));
        $this->runtime->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $releaseId, $bindingVersion, $bindingVersion, $system);
        $credentials = $kernel->get(PaymentCredentialCipher::class)->encrypt(['app_id' => 'test-merchant']);
        $this->transfer = PaymentTransferApprovalFixture::create($kernel, $credentials);
        $this->request = $this->submitForApproval($this->transfer);
    }

    private function submitForApproval(PaymentTransferEntity $transfer): ApprovalRequestEntity
    {
        $kernel = static::getContainer();
        $source = new AdminApiSource($this->reviewerId);
        $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create']);
        $service = new PaymentTransferApprovalRequestService(
            $kernel->get(PaymentTransferApprovalRequestStore::class),
            $this->runtime->get(ApprovalRequestService::class),
            $kernel->get(PaymentTransferPresenter::class),
        );

        return $service->submit($transfer->id, Context::createDefaultContext($source));
    }

    private function graphWithFinalReview(string $finalReviewerId): string
    {
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(str_replace('finance-user', $this->reviewerId, GraphFixture::json())));
        $second = clone $graph->nodes[1];
        $second->id = 'final-review';
        $second->config = clone $second->config;
        $second->config->assignees = [(object) ['kind' => 'core:users', 'userIds' => [$finalReviewerId]]];
        $graph->nodes[] = $second;
        $toEnd = clone $graph->connections[1];
        $toEnd->id = 'final-review-end';
        $toEnd->source = $second->id;
        $graph->connections[1]->target = $second->id;
        $graph->connections[] = $toEnd;

        return json_encode($graph, \JSON_THROW_ON_ERROR);
    }

    private function graphWithFinancialReview(string $releaseId): string
    {
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(GraphFixture::json()));
        $subflow = clone $graph->nodes[1];
        $subflow->id = 'financial-review';
        $subflow->type = 'core:subflow';
        $subflow->config = (object) ['releaseId' => $releaseId];
        $graph->nodes[] = $subflow;

        $toApproval = clone $graph->connections[0];
        $toApproval->id = 'financial-review-approval';
        $toApproval->source = $subflow->id;
        $graph->connections[0]->target = $subflow->id;
        $graph->connections[] = $toApproval;

        return json_encode($graph, \JSON_THROW_ON_ERROR);
    }

    private function reviewerContext(?string $userId = null): Context
    {
        $source = new AdminApiSource($userId ?? $this->reviewerId);
        $source->setPermissions([ApprovalInstanceService::DECIDE_PRIVILEGE]);

        return Context::createDefaultContext($source);
    }

    /**
     * @return list<string>
     */
    private function pendingRequestIds(Context $user): array
    {
        $page = static::getContainer()->get(ApprovalRequestQuery::class)->search(ApprovalRequestView::Todo, 25, 0, null, $user);

        return array_column($page['data'], 'id');
    }

    /**
     * @return array{taskId: string, executionId: string}
     */
    private function pendingReview(?string $instanceId = null): array
    {
        $task = $this->connection->fetchAssociative(
            'SELECT t.id, t.execution_id FROM approval_flow_task t INNER JOIN approval_flow_execution e ON e.id = t.execution_id WHERE e.instance_id = :id AND t.status = \'pending\'',
            ['id' => Uuid::fromHexToBytes($instanceId ?? $this->request->getInstanceId())],
        );
        static::assertNotFalse($task);

        return ['taskId' => Uuid::fromBytesToHex($task['id']), 'executionId' => Uuid::fromBytesToHex($task['execution_id'])];
    }

    private function complete(ApprovalOutcome $outcome, ?string $instanceId = null): ApprovalResult
    {
        $instanceId ??= $this->request->getInstanceId();
        $task = $this->pendingReview($instanceId);
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        $instances->decide($instanceId, $task['taskId'], Uuid::randomHex(), 2, $outcome, '', $this->reviewerContext());
        $instances->progress($instanceId, $task['executionId'], Uuid::randomHex(), 3, Context::createDefaultContext());

        return $this->approvalResult($instanceId);
    }

    private function approvalResult(?string $instanceId = null): ApprovalResult
    {
        $criteria = (new Criteria())->addFilter(new EqualsFilter('instanceId', $instanceId ?? $this->request->getInstanceId()));
        $entity = static::getContainer()->get('approval_flow_result.repository')->search($criteria, Context::createDefaultContext())->first();
        static::assertInstanceOf(ApprovalResultEntity::class, $entity);

        return new ApprovalResult($entity->getId(), $entity->getInstanceId(), $entity->getReleaseId(), $entity->getCommandId(), $entity->getAggregateVersion(), $entity->getOutcome(), $entity->getFinishedAt());
    }
}

/**
 * @internal
 */
#[Package('framework')]
final class RetryingReminderPolicy implements ApprovalTimeoutPolicy
{
    public int $attempts = 0;

    public function __construct(private readonly ApprovalTaskNotifier $notifier)
    {
    }

    public function onTimeout(OverdueApprovalTask $task, Context $context): void
    {
        $this->notifier->onTimeout($task, $context);
        if (++$this->attempts === 1) {
            throw ApprovalFlowException::invalidInstanceCommand('The first delivery did not finish.');
        }
    }
}
