<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\System\Payment\Transfer;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Api\Acl\Role\RoleAssigneeSource;
use Shopwell\Core\Framework\Api\Context\AdminApiSource;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingService;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskCollection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskCompletionReason;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskEntity;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\InitiatorAssigneeSource;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelJoinExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelNodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelSplitExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalRequestQuery;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalRequestView;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestService;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsFilter;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Sorting\FieldSorting;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\DatabaseTransactionBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\EnvTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\KernelTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseHelper\TestUser;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\System\Organization\Approval\DepartmentLeaderAssigneeSource;
use Shopwell\Core\System\Organization\Approval\DirectSupervisorAssigneeSource;
use Shopwell\Core\System\Organization\OrganizationDefaults;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferAmountNodeCompiler;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferAmountNodeExecutor;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalRequestService;
use Shopwell\Tests\Integration\Core\System\Payment\Transfer\_fixtures\PaymentTransferApprovalFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures\PublicationFixture;
use Symfony\Component\Filesystem\Filesystem;

/**
 * @internal
 */
#[Package('framework')]
class PaymentTransferParallelApprovalTest extends TestCase
{
    use DatabaseTransactionBehaviour;
    use EnvTestBehaviour;
    use KernelTestBehaviour;

    private const THRESHOLD = 10_000_000;

    private Filesystem $filesystem;

    private string $directory;

    protected function setUp(): void
    {
        $this->filesystem = new Filesystem();
        $this->directory = sys_get_temp_dir() . '/transfer-parallel-' . Uuid::randomHex();
        $manifest = PublicationFixture::writeManifest($this->filesystem, $this->directory, [
            InitiatorAssigneeSource::class,
            RoleAssigneeSource::class,
            DepartmentLeaderAssigneeSource::class,
            DirectSupervisorAssigneeSource::class,
            ParallelNodeCompiler::class,
            ParallelSplitExecutor::class,
            ParallelJoinExecutor::class,
            PaymentTransferAmountNodeCompiler::class,
            PaymentTransferAmountNodeExecutor::class,
        ]);
        $this->setEnvVars(['APPROVAL_FLOW_ARTIFACT_MANIFEST' => $manifest]);
    }

    protected function tearDown(): void
    {
        $this->filesystem->remove($this->directory);
    }

    #[DataProvider('decisions')]
    public function testParallelReviewCompletesAfterBothApprovalsOrOneRejection(ApprovalOutcome $financeDecision): void
    {
        $container = static::getContainer();
        $connection = $container->get(Connection::class);
        $finance = TestUser::createNewTestUser($connection)->getUserId();
        $risk = TestUser::createNewTestUser($connection)->getUserId();
        $system = Context::createDefaultContext();
        $release = $this->publish($this->graph($finance, $risk));
        $container->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $release, 0, 0, $system);

        $transfer = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD);
        $source = new AdminApiSource($finance);
        $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create']);
        $request = $container->get(PaymentTransferApprovalRequestService::class)->submit($transfer->id, Context::createDefaultContext($source));
        $instanceId = $request->getInstanceId();
        $tasks = $this->tasks($instanceId, $system);
        static::assertSame(['finance', 'risk'], array_map(static fn (ApprovalTaskEntity $task): ?string => $task->getExecution()?->getNodeId(), $tasks));
        static::assertSame([$finance, $risk], array_map(static fn (ApprovalTaskEntity $task): string => $task->getAssigneeId(), $tasks));
        [$financeTask, $riskTask] = $tasks;
        static::assertSame(ApprovalTaskStatus::Pending, $financeTask->getStatus());
        static::assertSame(ApprovalTaskStatus::Pending, $riskTask->getStatus());

        $instances = $container->get(ApprovalInstanceService::class);
        $decision = $instances->decide($instanceId, $financeTask->getId(), Uuid::randomHex(), 2, $financeDecision, '', $this->reviewer($finance));
        $progress = $instances->progress($instanceId, $financeTask->getExecutionId(), Uuid::randomHex(), $decision->aggregateVersion, $system);
        if ($financeDecision === ApprovalOutcome::Approved) {
            static::assertSame(ApprovalInstanceStatus::Running, $progress->status);
            [, $riskPending] = $this->tasks($instanceId, $system);
            static::assertSame(ApprovalTaskStatus::Pending, $riskPending->getStatus());
            static::assertSame(0, (int) $connection->fetchOne('SELECT COUNT(*) FROM approval_flow_result WHERE instance_id = :id', ['id' => Uuid::fromHexToBytes($instanceId)]));

            $decision = $instances->decide($instanceId, $riskTask->getId(), Uuid::randomHex(), $progress->aggregateVersion, ApprovalOutcome::Approved, '', $this->reviewer($risk));
            $progress = $instances->progress($instanceId, $riskTask->getExecutionId(), Uuid::randomHex(), $decision->aggregateVersion, $system);
        } else {
            [$financeTask, $riskTask] = $this->tasks($instanceId, $system);
            static::assertSame(ApprovalTaskStatus::Rejected, $financeTask->getStatus());
            static::assertSame(ApprovalTaskStatus::Cancelled, $riskTask->getStatus());
            static::assertSame(ApprovalTaskCompletionReason::PROCESS_REJECTED, $riskTask->getCompletionReason());
        }
        static::assertSame(ApprovalInstanceStatus::Completed, $progress->status);
        static::assertSame($financeDecision, $progress->outcome);
    }

    #[DataProvider('decisions')]
    public function testReturningTheFinanceReviewKeepsTheManagersPendingTask(ApprovalOutcome $financeDecision): void
    {
        $container = static::getContainer();
        $connection = $container->get(Connection::class);
        $financeId = TestUser::createNewTestUser($connection)->getUserId();
        $managerId = TestUser::createNewTestUser($connection)->getUserId();
        $finance = $this->reviewer($financeId);
        $manager = $this->reviewer($managerId);
        $system = Context::createDefaultContext();

        $graph = $this->graph($financeId, $managerId);
        $recheck = $graph['nodes'][4];
        $recheck['id'] = 'finance-recheck';
        $graph['nodes'][] = $recheck;
        $graph['connections']['finance'] = self::edge('finance', 'finance-recheck');
        $graph['connections'][] = self::edge('finance-recheck', 'join');
        $container->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $this->publish($graph), 0, 0, $system);

        $source = new AdminApiSource($financeId);
        $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create']);
        $transfer = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD);
        $request = $container->get(PaymentTransferApprovalRequestService::class)->submit($transfer->id, Context::createDefaultContext($source));
        $instanceId = $request->getInstanceId();
        [$firstReview, $managerTask] = $this->tasks($instanceId, $system);
        $instances = $container->get(ApprovalInstanceService::class);
        $approved = $instances->decide($instanceId, $firstReview->getId(), Uuid::randomHex(), 2, ApprovalOutcome::Approved, '', $finance);
        $progress = $instances->progress($instanceId, $firstReview->getExecutionId(), Uuid::randomHex(), $approved->aggregateVersion, $system);

        $query = $container->get(ApprovalRequestQuery::class);
        $detail = $query->detail($request->getId(), $finance);
        $executionIds = array_column($detail['executions'], 'id', 'nodeId');
        $taskIds = array_column($detail['tasks'], 'id', 'executionId');
        $recheckId = $taskIds[$executionIds['finance-recheck']];
        $targets = $instances->returnTargets($instanceId, $recheckId, $finance);
        static::assertSame([$firstReview->getExecutionId()], array_column($targets, 'executionId'));
        static::assertSame(['finance'], array_column($targets, 'nodeId'));
        $openVersion = $query->detail($request->getId(), $manager)['request']['aggregateVersion'];
        $instances->returnApproval($instanceId, $recheckId, Uuid::randomHex(), $progress->aggregateVersion, $targets[0]['executionId'], 'Check the amount again.', $finance);

        try {
            $instances->decide($instanceId, $managerTask->getId(), Uuid::randomHex(), $openVersion, ApprovalOutcome::Approved, 'Before refresh', $manager);
            static::fail('The open approval dialog used the version from before the finance return.');
        } catch (ApprovalFlowException $exception) {
            static::assertSame(ApprovalFlowException::INSTANCE_VERSION_CONFLICT, $exception->getErrorCode());
            static::assertSame(409, $exception->getStatusCode());
        }

        $detail = $query->detail($request->getId(), $manager);
        static::assertSame([$firstReview->getId()], array_column($detail['decisions'], 'taskId'));
        static::assertSame([$recheckId], array_column($detail['returns'], 'taskId'));
        static::assertSame([$firstReview->getExecutionId()], array_column($detail['returns'], 'targetExecutionId'));
        $steps = array_column($detail['executions'], null, 'id');
        static::assertSame('completed', $steps[$firstReview->getExecutionId()]['status']);
        static::assertSame('cancelled', $steps[$executionIds['finance-recheck']]['status']);
        static::assertSame('awaiting_approval', $steps[$managerTask->getExecutionId()]['status']);

        $pending = array_filter($detail['tasks'], static fn (array $task): bool => $task['status'] === 'pending');
        static::assertCount(2, $pending);
        $byAssignee = array_column($pending, null, 'assigneeId');
        $reopenedId = $byAssignee[$financeId]['executionId'];
        static::assertNotSame($firstReview->getExecutionId(), $reopenedId);
        static::assertSame('finance', $steps[$reopenedId]['nodeId']);
        static::assertSame('awaiting_approval', $steps[$reopenedId]['status']);
        static::assertSame($detail['diagrams'][0]['id'], $steps[$reopenedId]['diagramId']);
        static::assertSame($managerTask->getId(), $byAssignee[$managerId]['id']);
        static::assertSame($managerTask->getExecutionId(), $byAssignee[$managerId]['executionId']);

        $approved = $instances->decide($instanceId, $managerTask->getId(), Uuid::randomHex(), $detail['request']['aggregateVersion'], ApprovalOutcome::Approved, 'Confirmed after refresh', $manager);
        $waiting = $instances->progress($instanceId, $managerTask->getExecutionId(), Uuid::randomHex(), $approved->aggregateVersion, $system);
        static::assertSame(ApprovalInstanceStatus::Running, $waiting->status);
        $history = $query->detail($request->getId(), $manager)['decisions'];
        static::assertSame([$firstReview->getId(), $managerTask->getId()], array_column($history, 'taskId'));
        static::assertSame('approved', $history[1]['decision']);
        static::assertSame('Confirmed after refresh', $history[1]['reason']);
        static::assertSame([], $query->search(ApprovalRequestView::Todo, 25, 0, null, $manager)['data']);
        static::assertSame([$request->getId()], array_column($query->search(ApprovalRequestView::Todo, 25, 0, null, $finance)['data'], 'id'));

        $approved = $instances->decide($instanceId, $byAssignee[$financeId]['id'], Uuid::randomHex(), $waiting->aggregateVersion, ApprovalOutcome::Approved, '', $finance);
        $progress = $instances->progress($instanceId, $reopenedId, Uuid::randomHex(), $approved->aggregateVersion, $system);
        static::assertSame(ApprovalInstanceStatus::Running, $progress->status);

        $detail = $query->detail($request->getId(), $finance);
        $pending = array_values(array_filter($detail['tasks'], static fn (array $task): bool => $task['status'] === 'pending'));
        static::assertCount(1, $pending);
        [$finalReview] = $pending;
        $steps = array_column($detail['executions'], null, 'id');
        static::assertSame('finance-recheck', $steps[$finalReview['executionId']]['nodeId']);
        static::assertNotSame($recheckId, $finalReview['id']);
        static::assertSame('awaiting_signal', $steps[$executionIds['join']]['status']);

        $decision = $instances->decide($instanceId, $finalReview['id'], Uuid::randomHex(), $progress->aggregateVersion, $financeDecision, 'Amount reviewed', $finance);
        $completed = $instances->progress($instanceId, $finalReview['executionId'], Uuid::randomHex(), $decision->aggregateVersion, $system);
        static::assertSame(ApprovalInstanceStatus::Completed, $completed->status);
        static::assertSame($financeDecision, $completed->outcome);
        $detail = $query->detail($request->getId(), $finance);
        $steps = array_column($detail['executions'], null, 'id');
        static::assertSame($financeDecision === ApprovalOutcome::Approved ? 'completed' : 'cancelled', $steps[$executionIds['join']]['status']);
        $history = $detail['decisions'];
        static::assertSame([$firstReview->getId(), $managerTask->getId(), $byAssignee[$financeId]['id'], $finalReview['id']], array_column($history, 'taskId'));
        static::assertSame([$financeId, $managerId, $financeId, $financeId], array_column($history, 'assigneeId'));
        static::assertSame(['approved', 'approved', 'approved', $financeDecision->value], array_column($history, 'decision'));
        static::assertSame('Amount reviewed', $history[3]['reason']);
        static::assertSame([], $query->search(ApprovalRequestView::Todo, 25, 0, null, $manager)['data']);
        static::assertSame([], $query->search(ApprovalRequestView::Todo, 25, 0, null, $finance)['data']);
        static::assertSame([$financeDecision->value], $connection->fetchFirstColumn('SELECT outcome FROM approval_flow_result WHERE instance_id = :id', ['id' => Uuid::fromHexToBytes($instanceId)]));
    }

    public function testOnePublishedReleaseAssignsEachTransferToItsOwnRequester(): void
    {
        $container = static::getContainer();
        $connection = $container->get(Connection::class);
        $finance = TestUser::createNewTestUser($connection)->getUserId();
        $risk = TestUser::createNewTestUser($connection)->getUserId();
        $graph = $this->graph($finance, $risk);
        $graph['nodes'][2]['config']['assignees'] = [
            ['kind' => 'core:users', 'userIds' => [$finance]],
            ['kind' => 'core:initiator', 'version' => '1.0.0', 'options' => new \stdClass()],
        ];
        $system = Context::createDefaultContext();
        $release = $this->publish($graph);
        $container->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $release, 0, 0, $system);

        foreach ([$finance, $risk] as $requester) {
            $transfer = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
            $source = new AdminApiSource($requester);
            $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create']);
            $request = $container->get(PaymentTransferApprovalRequestService::class)->submit($transfer->id, Context::createDefaultContext($source));
            $tasks = $this->tasks($request->getInstanceId(), $system);

            static::assertEqualsCanonicalizing($requester === $finance ? [$finance] : [$finance, $requester], array_map(static fn (ApprovalTaskEntity $task): string => $task->getAssigneeId(), $tasks));
        }
    }

    public function testRoleMembersAreResolvedAtEachNodeEntry(): void
    {
        $container = static::getContainer();
        $connection = $container->get(Connection::class);
        $system = Context::createDefaultContext();
        $finance = TestUser::createNewTestUser($connection, [ApprovalInstanceService::DECIDE_PRIVILEGE]);
        $backup = TestUser::createNewTestUser($connection, [ApprovalInstanceService::DECIDE_PRIVILEGE]);
        $financeRole = $finance->getAclRoleId();
        $backupRole = $backup->getAclRoleId();
        static::assertNotNull($financeRole);
        static::assertNotNull($backupRole);

        $users = $container->get('user.repository');
        $users->update([
            ['id' => $finance->getUserId(), 'aclRoles' => [['id' => $backupRole]]],
            ['id' => $backup->getUserId(), 'active' => false],
        ], $system);
        $graph = $this->graph($finance->getUserId(), $backup->getUserId());
        $graph['nodes'][2]['config']['assignees'] = [
            ['kind' => 'acl:roles', 'version' => '1.0.0', 'options' => ['roleIds' => [$financeRole, $backupRole]]],
        ];
        $release = $this->publish($graph);
        $container->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $release, 0, 0, $system);

        $source = new AdminApiSource($finance->getUserId());
        $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create']);
        $requester = Context::createDefaultContext($source);
        $requests = $container->get(PaymentTransferApprovalRequestService::class);
        $first = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
        $firstRequest = $requests->submit($first->id, $requester);
        $firstTasks = $this->tasks($firstRequest->getInstanceId(), $system);
        static::assertCount(1, $firstTasks);
        static::assertSame($finance->getUserId(), $firstTasks[0]->getAssigneeId());

        $container->get('acl_user_role.repository')->delete([
            ['userId' => $finance->getUserId(), 'aclRoleId' => $financeRole],
            ['userId' => $finance->getUserId(), 'aclRoleId' => $backupRole],
        ], $system);
        $users->update([['id' => $backup->getUserId(), 'active' => true]], $system);
        $second = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
        $secondRequest = $requests->submit($second->id, $requester);
        $secondTasks = $this->tasks($secondRequest->getInstanceId(), $system);
        static::assertCount(1, $secondTasks);
        static::assertSame($backup->getUserId(), $secondTasks[0]->getAssigneeId());
        $originalTasks = $this->tasks($firstRequest->getInstanceId(), $system);
        static::assertCount(1, $originalTasks);
        static::assertSame($firstTasks[0]->getId(), $originalTasks[0]->getId());
        static::assertSame($finance->getUserId(), $originalTasks[0]->getAssigneeId());

        $users->update([['id' => $backup->getUserId(), 'active' => false]], $system);
        $third = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
        try {
            $requests->submit($third->id, $requester);
            static::fail('A transfer with no active reviewers must not start approval.');
        } catch (ApprovalFlowException $exception) {
            static::assertSame(ApprovalFlowException::emptyApprovalAssignees()->getErrorCode(), $exception->getErrorCode());
        }
        static::assertNull($container->get(ApprovalRequestService::class)->find('payment:transfer', $third->id, 1, $requester));

        $users->update([['id' => $backup->getUserId(), 'active' => true]], $system);
        $retried = $requests->submit($third->id, $requester);
        $tasks = $this->tasks($retried->getInstanceId(), $system);
        static::assertCount(1, $tasks);
        static::assertSame($backup->getUserId(), $tasks[0]->getAssigneeId());
    }

    public function testTransferIsAssignedToActiveLeadersOfTheRequestersPrimaryDepartment(): void
    {
        $container = static::getContainer();
        $system = Context::createDefaultContext();
        $finance = Uuid::randomHex();
        $sales = Uuid::randomHex();
        $container->get('organization_unit.repository')->create([
            ['id' => $finance, 'organizationId' => OrganizationDefaults::ORGANIZATION, 'name' => 'Finance', 'active' => true],
            ['id' => $sales, 'organizationId' => OrganizationDefaults::ORGANIZATION, 'name' => 'Sales', 'active' => true],
        ], $system);

        $requester = $this->departmentMember($finance);
        $container->get('user_organization_unit.repository')->create([['userId' => $requester, 'organizationUnitId' => $sales]], $system);
        $firstLeader = $this->departmentMember($finance, leader: true);
        $secondLeader = $this->departmentMember($finance, leader: true);
        $this->departmentMember($finance, leader: true, active: false);
        $this->departmentMember($sales, leader: true);

        $graph = $this->graph($firstLeader, $secondLeader);
        $graph['nodes'][2]['config']['assignees'] = [
            ['kind' => 'organization:department-leaders', 'version' => '1.0.0', 'options' => new \stdClass()],
        ];
        $release = $this->publish($graph);
        $container->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $release, 0, 0, $system);

        $source = new AdminApiSource($requester);
        $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create']);
        $context = Context::createDefaultContext($source);
        $requests = $container->get(PaymentTransferApprovalRequestService::class);
        $transfer = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
        $request = $requests->submit($transfer->id, $context);
        $tasks = $this->tasks($request->getInstanceId(), $system);
        static::assertEqualsCanonicalizing([$firstLeader, $secondLeader], array_map(static fn (ApprovalTaskEntity $task): string => $task->getAssigneeId(), $tasks));

        $container->get('organization_unit.repository')->update([['id' => $finance, 'active' => false]], $system);
        $transfer = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
        $this->expectExceptionObject(ApprovalFlowException::emptyApprovalAssignees());
        $requests->submit($transfer->id, $context);
    }

    public function testSingleApprovalCountsDistinctFixedUsersAndDepartmentLeadersAtEntry(): void
    {
        $container = static::getContainer();
        $system = Context::createDefaultContext();
        $department = Uuid::randomHex();
        $container->get('organization_unit.repository')->create([
            ['id' => $department, 'organizationId' => OrganizationDefaults::ORGANIZATION, 'name' => 'Legal', 'active' => true],
        ], $system);
        $requester = $this->departmentMember($department);
        $leader = $this->departmentMember($department, leader: true);
        $graph = $this->graph($leader, $leader);
        $graph['nodes'][2]['config']['assignees'][] = [
            'kind' => 'organization:department-leaders', 'version' => '1.0.0', 'options' => new \stdClass(),
        ];
        $graph['nodes'][2]['config']['policy']['kind'] = 'core:single';
        $release = $this->publish($graph);
        $container->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $release, 0, 0, $system);

        $source = new AdminApiSource($requester);
        $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create']);
        $context = Context::createDefaultContext($source);
        $requests = $container->get(PaymentTransferApprovalRequestService::class);
        $first = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
        $request = $requests->submit($first->id, $context);
        $tasks = $this->tasks($request->getInstanceId(), $system);
        static::assertCount(1, $tasks);
        static::assertSame($leader, $tasks[0]->getAssigneeId());

        $this->departmentMember($department, leader: true);
        $second = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
        try {
            $requests->submit($second->id, $context);
            static::fail('A single approval must reject two distinct reviewers.');
        } catch (ApprovalFlowException $exception) {
            static::assertSame(ApprovalFlowException::singleApprovalAssigneeRequired()->getErrorCode(), $exception->getErrorCode());
        }
        static::assertNull($container->get(ApprovalRequestService::class)->find('payment:transfer', $second->id, 1, $context));
    }

    /**
     * @param 'removed'|'inactive user'|'inactive department' $unavailable
     */
    #[DataProvider('unavailableDirectSupervisors')]
    public function testTransferFollowsTheReportingLineOfThePrimaryMembership(string $unavailable): void
    {
        $container = static::getContainer();
        $system = Context::createDefaultContext();
        $finance = Uuid::randomHex();
        $container->get('organization_unit.repository')->create([[
            'id' => $finance, 'organizationId' => OrganizationDefaults::ORGANIZATION, 'name' => 'Finance', 'active' => true,
        ]], $system);

        $primaryMembership = Uuid::randomHex();
        $supervisorMembership = Uuid::randomHex();
        $otherSupervisorMembership = Uuid::randomHex();
        $requester = $this->departmentMember(OrganizationDefaults::UNIT, membershipId: $primaryMembership);
        $supervisor = $this->departmentMember($finance, membershipId: $supervisorMembership);
        $otherSupervisor = $this->departmentMember(OrganizationDefaults::UNIT, leader: true, membershipId: $otherSupervisorMembership);
        $memberships = $container->get('user_organization_unit.repository');
        $memberships->update([['id' => $primaryMembership, 'supervisorMembershipId' => $supervisorMembership]], $system);
        $memberships->create([[
            'userId' => $requester, 'organizationUnitId' => $finance, 'supervisorMembershipId' => $otherSupervisorMembership,
        ]], $system);

        $graph = $this->graph($supervisor, $otherSupervisor);
        $graph['nodes'][2]['config']['assignees'] = [
            ['kind' => 'organization:direct-supervisor', 'version' => '1.0.0', 'options' => new \stdClass()],
        ];
        $release = $this->publish($graph);
        $container->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $release, 0, 0, $system);
        $source = new AdminApiSource($requester);
        $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create']);
        $context = Context::createDefaultContext($source);
        $requests = $container->get(PaymentTransferApprovalRequestService::class);
        $transfer = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
        $request = $requests->submit($transfer->id, $context);
        $tasks = $this->tasks($request->getInstanceId(), $system);
        static::assertCount(1, $tasks);
        static::assertSame($supervisor, $tasks[0]->getAssigneeId());

        match ($unavailable) {
            'removed' => $memberships->update([['id' => $primaryMembership, 'supervisorMembershipId' => null]], $system),
            'inactive user' => $container->get('user.repository')->update([['id' => $supervisor, 'active' => false]], $system),
            'inactive department' => $container->get('organization_unit.repository')->update([['id' => $finance, 'active' => false]], $system),
        };
        $nextTransfer = PaymentTransferApprovalFixture::create($container, amount: self::THRESHOLD - 1);
        $this->expectExceptionObject(ApprovalFlowException::emptyApprovalAssignees());
        $requests->submit($nextTransfer->id, $context);
    }

    public static function unavailableDirectSupervisors(): iterable
    {
        yield 'reporting line removed' => ['removed'];
        yield 'supervisor account disabled' => ['inactive user'];
        yield 'supervisor department disabled' => ['inactive department'];
    }

    public static function decisions(): iterable
    {
        yield 'both reviewers approve' => [ApprovalOutcome::Approved];
        yield 'finance vetoes' => [ApprovalOutcome::Rejected];
    }

    #[DataProvider('invalidScopes')]
    public function testDraftDiagnosticsLocateInvalidParallelScopesBeforePublication(string $problem, string $code, string $path): void
    {
        $container = static::getContainer();
        $context = Context::createDefaultContext();
        $reviewer = TestUser::createNewTestUser($container->get(Connection::class))->getUserId();
        $graph = $this->graph($reviewer, $reviewer);
        if ($problem === 'missing branch') {
            $graph['connections'] = array_filter(
                $graph['connections'],
                static fn (array $connection): bool => $connection['source'] !== 'split' || $connection['sourcePort'] !== 'right',
            );
        } elseif ($problem === 'path escapes') {
            $graph['connections']['risk']['target'] = 'end';
        } else {
            $graph['connections']['standard']['target'] = 'join';
        }
        $graph['connections'] = array_values($graph['connections']);

        $draft = $container->get(ApprovalDraftService::class)->create('Transfer parallel approval', json_encode($graph, \JSON_THROW_ON_ERROR), $context);
        $violation = $draft->diagnostics->violations[0];
        static::assertSame($code, $violation->code);
        static::assertSame($path, $violation->path);

        $this->expectExceptionObject(ApprovalFlowException::publicationGraphInvalid($code, $path, $violation->message));
        $container->get(ApprovalReleaseService::class)->preview($draft, $draft->revision);
    }

    public static function invalidScopes(): iterable
    {
        yield 'a split outlet has no branch' => ['missing branch', 'parallel_split_output', '/nodes/3/ports/2'];
        yield 'one branch skips the join' => ['path escapes', 'parallel_branch_escapes', '/connections/7/target'];
        yield 'an incoming path skips the split' => ['bypass', 'parallel_branch_entry', '/connections/3/target'];
    }

    private function departmentMember(string $department, bool $leader = false, bool $active = true, ?string $membershipId = null): string
    {
        $container = static::getContainer();
        $userId = TestUser::createNewTestUser($container->get(Connection::class))->getUserId();
        $container->get('user.repository')->update([[
            'id' => $userId,
            'active' => $active,
            'organizationUnitMappings' => [[
                'id' => $membershipId ?? Uuid::randomHex(),
                'organizationUnitId' => $department,
                'isPrimary' => true,
                'isLeader' => $leader,
            ]],
            'positionMappings' => [['positionId' => OrganizationDefaults::POSITION, 'organizationUnitId' => $department, 'isPrimary' => true]],
        ]], Context::createDefaultContext());

        return $userId;
    }

    /**
     * @param array{connections: array<array-key, array<string, mixed>>, ...} $graph
     */
    private function publish(array $graph): string
    {
        $container = static::getContainer();
        $context = Context::createDefaultContext();
        $graph['connections'] = array_values($graph['connections']);
        $draft = $container->get(ApprovalDraftService::class)->create('Transfer parallel approval', json_encode($graph, \JSON_THROW_ON_ERROR), $context);
        $releases = $container->get(ApprovalReleaseService::class);

        return $releases->publish($draft->definitionId, $draft->revision, $releases->preview($draft, $draft->revision), $context)->id;
    }

    private function reviewer(string $id): Context
    {
        $source = new AdminApiSource($id);
        $source->setPermissions([ApprovalInstanceService::DECIDE_PRIVILEGE]);

        return Context::createDefaultContext($source);
    }

    /**
     * @return list<ApprovalTaskEntity>
     */
    private function tasks(string $instanceId, Context $context): array
    {
        /** @var EntityRepository<ApprovalTaskCollection> $repository */
        $repository = static::getContainer()->get('approval_flow_task.repository');
        $criteria = (new Criteria())
            ->addAssociation('execution')
            ->addFilter(new EqualsFilter('execution.instanceId', $instanceId))
            ->addSorting(new FieldSorting('execution.nodeId'));

        return array_values($repository->search($criteria, $context)->getEntities()->getElements());
    }

    /**
     * @return array{nodes: list<array<string, mixed>>, connections: array<array-key, array<string, mixed>>, ...}
     */
    private function graph(string $finance, string $risk): array
    {
        $approval = static fn (string $userId): array => [
            'assignees' => [['kind' => 'core:users', 'userIds' => [$userId]]],
            'policy' => ['kind' => 'core:all', 'reject' => 'veto'],
            'fields' => [],
            'emptyAssignees' => 'incident',
        ];

        return [
            'schemaVersion' => '1.0.0',
            'id' => 'transfer-parallel',
            'meta' => ['name' => 'Transfer parallel approval', 'editingMode' => 'oa', 'formSchemaRef' => 'payment:transfer'],
            'nodes' => [
                self::node('start', 'core:start', ['businessType' => 'payment:transfer'], ['out' => 'output']),
                self::node('amount', 'payment:transfer-amount', ['currency' => 'CNY', 'threshold' => self::THRESHOLD], ['in' => 'input', 'below' => 'output', 'atOrAbove' => 'output']),
                self::node('standard', 'core:approval', $approval($finance), ['in' => 'input', 'out' => 'output']),
                self::node('split', 'core:parallel-split', ['joinNodeId' => 'join'], ['in' => 'input', 'left' => 'output', 'right' => 'output']),
                self::node('finance', 'core:approval', $approval($finance), ['in' => 'input', 'out' => 'output']),
                self::node('risk', 'core:approval', $approval($risk), ['in' => 'input', 'out' => 'output']),
                self::node('join', 'core:parallel-join', new \stdClass(), ['in' => 'input', 'out' => 'output'], 'many'),
                self::node('end', 'core:end', ['outcome' => 'approved'], ['in' => 'input'], 'many'),
            ],
            'connections' => [
                self::edge('start', 'amount'),
                self::edge('amount', 'standard', 'below'),
                self::edge('amount', 'split', 'atOrAbove'),
                'standard' => self::edge('standard', 'end'),
                self::edge('split', 'finance', 'left'),
                self::edge('split', 'risk', 'right'),
                'finance' => self::edge('finance', 'join'),
                'risk' => self::edge('risk', 'join'),
                self::edge('join', 'end'),
            ],
            'layout' => ['algorithm' => 'core:layered', 'nodes' => []],
            'extensions' => new \stdClass(),
        ];
    }

    /**
     * @param array<string, mixed>|\stdClass $config
     * @param array<string, string> $ports
     *
     * @return array<string, mixed>
     */
    private static function node(string $id, string $type, array|\stdClass $config, array $ports, string $inputCardinality = 'one'): array
    {
        $descriptors = [];
        foreach ($ports as $port => $direction) {
            $descriptors[] = ['id' => $port, 'direction' => $direction, 'channel' => 'control', 'cardinality' => $direction === 'input' ? $inputCardinality : 'one'];
        }

        return ['id' => $id, 'type' => $type, 'typeVersion' => '1.0.0', 'config' => $config, 'ports' => $descriptors, 'position' => ['x' => 0, 'y' => 0], 'extensions' => new \stdClass()];
    }

    /**
     * @return array<string, mixed>
     */
    private static function edge(string $source, string $target, string $sourcePort = 'out'): array
    {
        return ['id' => $source . '-' . $target, 'source' => $source, 'target' => $target, 'sourcePort' => $sourcePort, 'targetPort' => 'in', 'condition' => ['kind' => 'always'], 'extensions' => new \stdClass()];
    }
}
