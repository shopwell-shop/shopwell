<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Query;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Api\Context\AdminApiSource;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingService;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphDiagnostics;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\ApprovalExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\NodeTypeLoader;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\NodeEffectType;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Specification\NodeTypeSpecification;
use Shopwell\Core\Framework\ApprovalFlow\Node\Compilation\NodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalFieldConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalRequestQuery;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalRequestView;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestEntity;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestService;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\DatabaseTransactionBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\KernelTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseHelper\TestUser;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\_fixtures\ApprovalRuntimeFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Graph\_fixtures\GraphFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures\PublicationFixture;
use Symfony\Component\DependencyInjection\ContainerBuilder;
use Symfony\Component\Filesystem\Filesystem;

/**
 * @phpstan-import-type GraphPayload from GraphDiagnostics
 *
 * @internal
 */
#[Package('framework')]
class ApprovalRequestQueryTest extends TestCase
{
    use DatabaseTransactionBehaviour;
    use KernelTestBehaviour;

    private Connection $connection;

    private ContainerBuilder $runtime;

    private Filesystem $filesystem;

    private string $directory;

    private string $authorId;

    private string $reviewerId;

    private string $otherReviewerId;

    private ApprovalRequestEntity $request;

    protected function setUp(): void
    {
        $kernel = static::getContainer();
        $this->connection = $kernel->get(Connection::class);
        $this->authorId = TestUser::createNewTestUser($this->connection)->getUserId();
        $this->reviewerId = TestUser::createNewTestUser($this->connection)->getUserId();
        $this->otherReviewerId = TestUser::createNewTestUser($this->connection)->getUserId();
        $this->connection->update('user', ['name' => 'Alice'], ['id' => Uuid::fromHexToBytes($this->authorId)]);
        $this->filesystem = new Filesystem();
        $this->directory = sys_get_temp_dir() . '/approval-query-' . Uuid::randomHex();
        $this->runtime = ApprovalRuntimeFixture::container($kernel, PublicationFixture::writeManifest($this->filesystem, $this->directory));
        $graph = json_decode(GraphFixture::json(), flags: \JSON_THROW_ON_ERROR);
        $configuration = $this->assignReviewers($graph);
        $policy = $configuration->policy;
        static::assertInstanceOf(\stdClass::class, $policy);
        $policy->kind = 'core:any';
        $configuration->fields = [
            ['field' => 'form.amount', 'access' => 'readOnly', 'required' => false],
            ['field' => 'form.recipient', 'access' => 'hidden', 'required' => false],
        ];
        $releaseId = ApprovalRuntimeFixture::publish($kernel, $this->runtime, json_encode($graph, \JSON_THROW_ON_ERROR));
        $bindings = $this->runtime->get(ApprovalBindingService::class);
        $bindings->save('payment:transfer', '1.0.0', $releaseId, 0, Context::createDefaultContext());
        $bindings->activate('payment:transfer', 1, 0, Context::createDefaultContext());
        $this->request = $this->submit($this->authorId);
    }

    protected function tearDown(): void
    {
        $this->filesystem->remove($this->directory);
    }

    public function testTodoBelongsToTheCurrentReviewerAndReturnsNoForm(): void
    {
        $query = static::getContainer()->get(ApprovalRequestQuery::class);
        $result = $query->search(ApprovalRequestView::Todo, limit: 25, offset: 0, status: null, context: $this->context($this->reviewerId));

        static::assertSame(1, $result['meta']['total']);
        static::assertSame($this->request->getId(), $result['data'][0]['id']);
        static::assertSame('running', $result['data'][0]['status']);
        static::assertArrayHasKey('dueAt', $result['data'][0]);
        static::assertNull($result['data'][0]['dueAt']);
        static::assertSame('Transfer approval', $result['data'][0]['title']);
        static::assertSame('Alice', $result['data'][0]['initiatorName']);
        static::assertArrayNotHasKey('form', $result['data'][0]);
        static::assertSame(0, $query->search(ApprovalRequestView::Todo, 25, 0, null, $this->context($this->authorId))['meta']['total']);
    }

    public function testTodoUsesMyEarliestPendingDeadlineAndDetailKeepsEachTasksDeadline(): void
    {
        $query = static::getContainer()->get(ApprovalRequestQuery::class);
        $context = $this->context($this->reviewerId);
        $tasks = array_column($query->detail($this->request->getId(), $context)['tasks'], 'id', 'assigneeId');
        $this->connection->update('approval_flow_task', ['due_at' => '2026-12-03 10:00:00'], ['id' => Uuid::fromHexToBytes($tasks[$this->reviewerId])]);
        $this->connection->update('approval_flow_task', ['due_at' => '2026-12-01 10:00:00'], ['id' => Uuid::fromHexToBytes($tasks[$this->otherReviewerId])]);

        $parallelExecution = Uuid::randomBytes();
        $this->connection->insert('approval_flow_execution', [
            'id' => $parallelExecution,
            'instance_id' => Uuid::fromHexToBytes($this->request->getInstanceId()),
            'node_id' => 'second-review',
            'sequence' => 3,
            'status' => 'awaiting_approval',
            'created_at' => '2026-12-01 00:00:00',
        ]);
        $parallelTask = Uuid::randomBytes();
        $this->connection->insert('approval_flow_task', [
            'id' => $parallelTask,
            'execution_id' => $parallelExecution,
            'assignee_id' => Uuid::fromHexToBytes($this->reviewerId),
            'status' => 'pending',
            'due_at' => '2026-12-02 10:00:00.123',
            'created_at' => '2026-12-01 00:00:00',
        ]);

        $todo = $query->search(ApprovalRequestView::Todo, 25, 0, null, $context);
        static::assertSame(1, $todo['meta']['total']);
        static::assertSame('2026-12-02T10:00:00.123+00:00', $todo['data'][0]['dueAt'] ?? null);

        $detail = $query->detail($this->request->getId(), $context);
        static::assertEquals((object) [], $detail['participantUsernames']);
        $deadlines = array_column($detail['tasks'], 'dueAt', 'id');
        static::assertSame('2026-12-02T10:00:00.123+00:00', $deadlines[Uuid::fromBytesToHex($parallelTask)]);
        static::assertSame('2026-12-03T10:00:00.000+00:00', $deadlines[$tasks[$this->reviewerId]]);
        static::assertSame('2026-12-01T10:00:00.000+00:00', $deadlines[$tasks[$this->otherReviewerId]]);

        $this->connection->update('approval_flow_task', ['status' => 'blocked'], ['id' => $parallelTask]);
        static::assertSame('2026-12-03T10:00:00.000+00:00', $query->search(ApprovalRequestView::Todo, 25, 0, null, $context)['data'][0]['dueAt'] ?? null);
    }

    public function testDoneExcludesTasksCancelledByAnotherReviewersDecision(): void
    {
        $this->decide(ApprovalOutcome::Approved, 'Agreed with the amount.');
        $query = static::getContainer()->get(ApprovalRequestQuery::class);

        static::assertSame(1, $query->search(ApprovalRequestView::Done, 25, 0, null, $this->context($this->reviewerId))['meta']['total']);
        static::assertSame(0, $query->search(ApprovalRequestView::Done, 25, 0, null, $this->context($this->otherReviewerId))['meta']['total']);
        static::assertSame(0, $query->search(ApprovalRequestView::Todo, 25, 0, null, $this->context($this->otherReviewerId))['meta']['total']);
    }

    public function testStartedAppliesOwnershipBeforePagingAndCounting(): void
    {
        $second = $this->submit($this->authorId);
        $this->submit($this->otherReviewerId);
        $query = static::getContainer()->get(ApprovalRequestQuery::class);
        $first = $query->search(ApprovalRequestView::Started, 1, 0, null, $this->context($this->authorId));
        $next = $query->search(ApprovalRequestView::Started, 1, 1, null, $this->context($this->authorId));

        static::assertSame(2, $first['meta']['total']);
        static::assertSame(2, $next['meta']['total']);
        static::assertCount(1, $first['data']);
        static::assertCount(1, $next['data']);
        static::assertEqualsCanonicalizing([$this->request->getId(), $second->getId()], [$first['data'][0]['id'], $next['data'][0]['id']]);
        static::assertSame([], $query->search(ApprovalRequestView::Started, 25, 2, null, $this->context($this->authorId))['data']);
    }

    public function testTodoExcludesSuspendedRequestsButStartedCanFilterThem(): void
    {
        $source = new AdminApiSource($this->authorId);
        $source->setPermissions(['approval_flow_instance:manage']);
        $this->runtime->get(ApprovalInstanceService::class)->suspend($this->request->getInstanceId(), Uuid::randomHex(), 2, 'Review paused', Context::createDefaultContext($source));
        $query = static::getContainer()->get(ApprovalRequestQuery::class);

        static::assertSame(0, $query->search(ApprovalRequestView::Todo, 25, 0, null, $this->context($this->reviewerId))['meta']['total']);
        static::assertSame(1, $query->search(ApprovalRequestView::Started, 25, 0, ApprovalInstanceStatus::Suspended, $this->context($this->authorId))['meta']['total']);
        static::assertSame(0, $query->search(ApprovalRequestView::Started, 25, 0, ApprovalInstanceStatus::Running, $this->context($this->authorId))['meta']['total']);
    }

    public function testDetailIncludesUsernamesOnlyForParticipantsWhoShareAName(): void
    {
        $this->connection->update('user', ['name' => 'Alice', 'username' => 'alice.finance'], ['id' => Uuid::fromHexToBytes($this->reviewerId)]);
        $this->connection->update('user', ['username' => 'alice.sales'], ['id' => Uuid::fromHexToBytes($this->authorId)]);

        $query = static::getContainer()->get(ApprovalRequestQuery::class);
        $detail = $query->detail($this->request->getId(), $this->context($this->reviewerId));

        static::assertEquals((object) [
            $this->authorId => 'alice.sales',
            $this->reviewerId => 'alice.finance',
        ], $detail['participantUsernames']);
        static::assertSame('Alice', $detail['participantNames']->{$this->reviewerId});
        static::assertSame('Alice', $detail['request']['initiatorName']);
    }

    public function testReviewerDetailHidesUnassignedFieldsAndRetainsPersonalOpinions(): void
    {
        $this->decide(ApprovalOutcome::Rejected, 'The payment needs correction.');
        $query = static::getContainer()->get(ApprovalRequestQuery::class);

        $detail = $query->detail($this->request->getId(), $this->context($this->reviewerId));

        static::assertEquals((object) ['amount' => 100], $detail['form']);
        static::assertSame(['form.amount'], array_keys(get_object_vars($detail['formLabels'])));
        static::assertSame('Alice', $detail['participantNames']->{$this->authorId});
        static::assertCount(2, $detail['tasks']);
        static::assertCount(1, $detail['decisions']);
        static::assertSame('rejected', $detail['decisions'][0]['decision']);
        static::assertSame($this->reviewerId, $detail['decisions'][0]['assigneeId']);
        static::assertSame('The payment needs correction.', $detail['decisions'][0]['reason']);
        static::assertEquals((object) ['amount' => 100], $query->detail($this->request->getId(), $this->context($this->otherReviewerId))['form']);
        static::assertSame('Li ••••1234', $query->detail($this->request->getId(), $this->context($this->authorId))['form']->recipient);
        static::assertArrayNotHasKey('actorJson', $detail['decisions'][0]);
        static::assertArrayNotHasKey('businessRevision', $detail);
    }

    public function testReviewerReadsFieldGrantsFromACustomApprovalAfterPublication(): void
    {
        $kernel = static::getContainer();
        $manifest = PublicationFixture::writeManifest($this->filesystem, $this->directory, [LegalReviewCompiler::class, LegalReviewExecutor::class]);
        $runtime = ApprovalRuntimeFixture::container($kernel, $manifest, static function (ContainerBuilder $container): void {
            $container->register(LegalReviewLoader::class)->addTag('approval_flow.node_type_loader');
            $container->register(LegalReviewCompiler::class)->addTag('approval_flow.node_compiler');
            $container->register(LegalReviewExecutor::class)->addTag('approval_flow.node_executor');
        });
        /** @var GraphPayload $graph */
        $graph = json_decode(GraphFixture::json(), flags: \JSON_THROW_ON_ERROR);
        $graph->meta->formSchemaRef = 'urn:shopwell:form:transfer:1.0.0';
        $graph->nodes[0]->config->businessType = 'approval:transfer';
        $graph->nodes[1]->type = LegalReviewLoader::TYPE;
        $graph->nodes[1]->config = (object) ['lawyer' => $this->reviewerId];
        $context = Context::createDefaultContext();
        $draft = $runtime->get(ApprovalDraftService::class)->create('Legal review', json_encode($graph, \JSON_THROW_ON_ERROR), $context);
        $releases = $runtime->get(ApprovalReleaseService::class);
        $release = $releases->publish($draft->definitionId, 1, $releases->preview($draft, 1), $context);
        $runtime->get(ApprovalBindingService::class)->activateRelease('approval:transfer', '1.0.0', $release->id, 0, 0, $context);
        $requests = $runtime->get(ApprovalRequestService::class);
        $author = $this->context($this->authorId);
        $request = $requests->create('approval:transfer', Uuid::randomHex(), 1, hash('sha256', 'legal'), '{"amount":900,"currency":"CNY","recipient":"Private","purpose":"Contract renewal"}', $author);
        $requests->start($request->getId(), $author);

        // The reader runs in the ordinary kernel, without the node extension.
        $detail = $kernel->get(ApprovalRequestQuery::class)->detail($request->getId(), $this->context($this->reviewerId));
        static::assertSame([$this->reviewerId], array_column($detail['tasks'], 'assigneeId'));
        static::assertEquals((object) ['purpose' => 'Contract renewal'], $detail['form']);
        static::assertSame(['form.purpose'], array_keys(get_object_vars($detail['formLabels'])));
    }

    public function testOutsidersCannotReadARequestEvenWithItsIdentifier(): void
    {
        $this->expectExceptionObject(ApprovalFlowException::requestNotFound($this->request->getId()));

        static::getContainer()->get(ApprovalRequestQuery::class)->detail($this->request->getId(), $this->context(Uuid::randomHex()));
    }

    public function testPersonalQueriesRequireAnAdministratorUserIdentity(): void
    {
        $this->expectExceptionObject(ApprovalFlowException::requestActorRequired());

        static::getContainer()->get(ApprovalRequestQuery::class)->search(ApprovalRequestView::Started, 25, 0, null, Context::createDefaultContext());
    }

    public function testIntegrationIdentityCannotReadPersonalRequests(): void
    {
        $source = new AdminApiSource($this->authorId, Uuid::randomHex());
        $this->expectExceptionObject(ApprovalFlowException::requestActorRequired());

        static::getContainer()->get(ApprovalRequestQuery::class)->detail($this->request->getId(), Context::createDefaultContext($source));
    }

    public function testOtherPendingTasksDoNotKeepMyDecidedTaskInTodo(): void
    {
        $this->decide(ApprovalOutcome::Approved, 'First request finished.');
        $request = $this->submitAllReviewersRequest();
        $taskId = $this->connection->fetchOne('SELECT t.id FROM approval_flow_task t INNER JOIN approval_flow_execution e ON e.id = t.execution_id WHERE e.instance_id = :instance AND t.assignee_id = :user', ['instance' => Uuid::fromHexToBytes($request->getInstanceId()), 'user' => Uuid::fromHexToBytes($this->reviewerId)]);
        static::assertIsString($taskId);
        $this->runtime->get(ApprovalInstanceService::class)->decide($request->getInstanceId(), Uuid::fromBytesToHex($taskId), Uuid::randomHex(), 2, ApprovalOutcome::Approved, 'My review is finished.', $this->context($this->reviewerId));
        $query = static::getContainer()->get(ApprovalRequestQuery::class);

        static::assertSame(0, $query->search(ApprovalRequestView::Todo, 25, 0, null, $this->context($this->reviewerId))['meta']['total']);
        static::assertSame(1, $query->search(ApprovalRequestView::Todo, 25, 0, null, $this->context($this->otherReviewerId))['meta']['total']);
        static::assertSame(2, $query->search(ApprovalRequestView::Done, 25, 0, null, $this->context($this->reviewerId))['meta']['total']);
    }

    public function testOpinionsFollowDecisionOrderInsteadOfTaskIdentifierOrder(): void
    {
        $request = $this->submitAllReviewersRequest();
        $tasks = $this->connection->fetchAllAssociative('SELECT t.id, t.assignee_id FROM approval_flow_task t INNER JOIN approval_flow_execution e ON e.id = t.execution_id WHERE e.instance_id = :instance ORDER BY t.id', ['instance' => Uuid::fromHexToBytes($request->getInstanceId())]);
        static::assertCount(2, $tasks);
        $instances = $this->runtime->get(ApprovalInstanceService::class);
        // The larger task ID votes first; the detail must retain the order in which decisions committed.
        $instances->decide($request->getInstanceId(), Uuid::fromBytesToHex($tasks[1]['id']), Uuid::randomHex(), 2, ApprovalOutcome::Approved, 'Earlier opinion', $this->context(Uuid::fromBytesToHex($tasks[1]['assignee_id'])));
        $instances->decide($request->getInstanceId(), Uuid::fromBytesToHex($tasks[0]['id']), Uuid::randomHex(), 3, ApprovalOutcome::Approved, 'Later opinion', $this->context(Uuid::fromBytesToHex($tasks[0]['assignee_id'])));

        $detail = static::getContainer()->get(ApprovalRequestQuery::class)->detail($request->getId(), $this->context($this->authorId));

        static::assertSame(['Earlier opinion', 'Later opinion'], array_column($detail['decisions'], 'reason'));
        static::assertSame([3, 4], array_column($detail['decisions'], 'aggregateVersion'));
    }

    private function submitAllReviewersRequest(): ApprovalRequestEntity
    {
        $graph = json_decode(GraphFixture::json(), flags: \JSON_THROW_ON_ERROR);
        $this->assignReviewers($graph);
        $releaseId = ApprovalRuntimeFixture::publish(static::getContainer(), $this->runtime, json_encode($graph, \JSON_THROW_ON_ERROR));
        $bindings = $this->runtime->get(ApprovalBindingService::class);
        $bindings->save('payment:transfer', '1.0.0', $releaseId, 1, Context::createDefaultContext());
        $bindings->activate('payment:transfer', 2, 1, Context::createDefaultContext());

        return $this->submit($this->authorId);
    }

    private function decide(ApprovalOutcome $outcome, string $reason): void
    {
        $taskId = $this->connection->fetchOne('SELECT id FROM approval_flow_task WHERE assignee_id = :id', ['id' => Uuid::fromHexToBytes($this->reviewerId)]);
        static::assertIsString($taskId);
        $this->runtime->get(ApprovalInstanceService::class)->decide($this->request->getInstanceId(), Uuid::fromBytesToHex($taskId), Uuid::randomHex(), 2, $outcome, $reason, $this->context($this->reviewerId));
    }

    private function assignReviewers(mixed $graph): \stdClass
    {
        static::assertInstanceOf(\stdClass::class, $graph);
        $nodes = $graph->nodes;
        static::assertIsArray($nodes);
        $node = $nodes[1];
        static::assertInstanceOf(\stdClass::class, $node);
        $configuration = $node->config;
        static::assertInstanceOf(\stdClass::class, $configuration);
        $assignees = $configuration->assignees;
        static::assertIsArray($assignees);
        $users = $assignees[0];
        static::assertInstanceOf(\stdClass::class, $users);
        $users->userIds = [$this->reviewerId, $this->otherReviewerId];

        return $configuration;
    }

    private function submit(string $authorId): ApprovalRequestEntity
    {
        $service = $this->runtime->get(ApprovalRequestService::class);
        $context = $this->context($authorId);
        $request = $service->create('payment:transfer', Uuid::randomHex(), 1, hash('sha256', 'revision'), '{"amount":100,"currency":"CNY","recipient":"Li ••••1234","paymentAccount":"Merchant","reason":null}', $context);
        $service->start($request->getId(), $context);

        return $request;
    }

    private function context(string $userId): Context
    {
        $source = new AdminApiSource($userId);
        $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create', 'approval_flow_task:decide']);

        return Context::createDefaultContext($source);
    }
}

/**
 * @internal
 */
#[Package('framework')]
class LegalReviewLoader implements NodeTypeLoader
{
    public const TYPE = 'legal:review';

    public function load(): array
    {
        return [new NodeTypeSpecification(
            self::TYPE,
            '1.0.0',
            'legal.review',
            self::class,
            '{"$id":"urn:legal:review","type":"object","required":["lawyer"],"properties":{"lawyer":{"type":"string"}},"additionalProperties":false}',
            ['in' => 'input', 'out' => 'output'],
            [NodeEffectType::RequestApproval],
        )];
    }
}

/**
 * @internal
 */
#[Package('framework')]
class LegalReviewCompiler implements NodeCompiler
{
    public function getTypes(): array
    {
        return [LegalReviewLoader::TYPE => ['1.0.0']];
    }

    public function compile(string $type, string $version, string $configurationJson): ApprovalNodeConfiguration
    {
        /** @var object{lawyer: string} $configuration */
        $configuration = json_decode($configurationJson, flags: \JSON_THROW_ON_ERROR);

        return new ApprovalNodeConfiguration(
            [$configuration->lawyer],
            ApprovalNodeConfiguration::SINGLE,
            [new ApprovalFieldConfiguration('form.purpose', ApprovalFieldConfiguration::READ_ONLY, required: false)],
            ApprovalNodeConfiguration::EMPTY_INCIDENT,
        );
    }
}

/**
 * @internal
 */
#[Package('framework')]
class LegalReviewExecutor extends ApprovalExecutor
{
    public function getType(): string
    {
        return LegalReviewLoader::TYPE;
    }
}
