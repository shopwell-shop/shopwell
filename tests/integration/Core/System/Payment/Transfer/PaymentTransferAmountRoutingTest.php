<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\System\Payment\Transfer;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Api\Context\AdminApiSource;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingService;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphCodec;
use Shopwell\Core\Framework\ApprovalFlow\Graph\DraftGraph;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalRoutePreview;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseService;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\DatabaseTransactionBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\EnvTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\KernelTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseHelper\TestUser;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferAmountNodeCompiler;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferAmountNodeExecutor;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalException;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalRequestService;
use Shopwell\Tests\Integration\Core\System\Payment\Transfer\_fixtures\PaymentTransferApprovalFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Graph\_fixtures\GraphFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures\PublicationFixture;
use Symfony\Component\Filesystem\Filesystem;

/**
 * @internal
 */
#[Package('framework')]
class PaymentTransferAmountRoutingTest extends TestCase
{
    use DatabaseTransactionBehaviour;
    use EnvTestBehaviour;
    use KernelTestBehaviour;

    private const THRESHOLD = 100_000;

    private Filesystem $filesystem;

    private string $directory;

    protected function setUp(): void
    {
        $this->filesystem = new Filesystem();
        $this->directory = sys_get_temp_dir() . '/transfer-amount-' . Uuid::randomHex();
        $manifest = PublicationFixture::writeManifest($this->filesystem, $this->directory, [
            ConditionNodeCompiler::class,
            ConditionNodeExecutor::class,
            PaymentTransferAmountNodeCompiler::class,
            PaymentTransferAmountNodeExecutor::class,
        ]);
        $this->setEnvVars(['APPROVAL_FLOW_ARTIFACT_MANIFEST' => $manifest]);
    }

    protected function tearDown(): void
    {
        $this->filesystem->remove($this->directory);
    }

    #[DataProvider('transfers')]
    public function testOnlyTheSelectedBranchCreatesATransferApprovalTask(int $amount, string $currency, string $expectedNode, bool $conditional = false): void
    {
        $container = static::getContainer();
        $connection = $container->get(Connection::class);
        $finance = TestUser::createNewTestUser($connection)->getUserId();
        $manager = TestUser::createNewTestUser($connection)->getUserId();
        $reviewers = ['review' => $finance, 'manager' => $manager];
        if ($conditional) {
            $reviewers['foreign'] = TestUser::createNewTestUser($connection)->getUserId();
            $graph = $this->conditionGraph($finance, $manager, $reviewers['foreign']);
        } else {
            $graph = $this->graph($finance, $manager);
        }
        $releaseId = $this->publish($graph);

        $preview = $container->get(ApprovalRoutePreview::class)->preview(
            new DraftGraph($graph),
            new NodeExecutionContext(json_encode(['amount' => $amount, 'currency' => $currency], \JSON_THROW_ON_ERROR)),
        );
        static::assertSame(['start', 'amount', $expectedNode, 'end'], array_column($preview, 'nodeId'));
        static::assertSame([$reviewers[$expectedNode]], $preview[2]['assigneeIds'] ?? null);

        $container->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $releaseId, 0, 0, Context::createDefaultContext());
        $transfer = PaymentTransferApprovalFixture::create($container, amount: $amount, currency: $currency);
        $source = new AdminApiSource($finance);
        $source->setPermissions(['approval_flow_request:create', 'approval_flow_instance:create']);
        $request = $container->get(PaymentTransferApprovalRequestService::class)->submit($transfer->id, Context::createDefaultContext($source));

        $tasks = $connection->fetchAllAssociative(
            'SELECT e.node_id, LOWER(HEX(t.assignee_id)) AS assignee_id, t.status
             FROM approval_flow_task t
             INNER JOIN approval_flow_execution e ON e.id = t.execution_id
             WHERE e.instance_id = :instance',
            ['instance' => Uuid::fromHexToBytes($request->getInstanceId())],
        );

        static::assertSame([[
            'node_id' => $expectedNode,
            'assignee_id' => $reviewers[$expectedNode],
            'status' => 'pending',
        ]], $tasks);
    }

    public static function transfers(): iterable
    {
        yield 'below the threshold goes to finance' => [self::THRESHOLD - 1, 'CNY', 'review'];
        yield 'exactly at the threshold goes to the manager' => [self::THRESHOLD, 'CNY', 'manager'];
        yield 'above the threshold goes to the manager' => [self::THRESHOLD + 1, 'CNY', 'manager'];
        yield 'a different currency goes to the manager' => [1, 'JPY', 'manager'];
        yield 'conditional lower amount follows the explicit branch' => [self::THRESHOLD - 1, 'CNY', 'review', true];
        yield 'conditional exact threshold follows the default' => [self::THRESHOLD, 'CNY', 'manager', true];
        yield 'conditional different currency goes to the foreign currency reviewer' => [1, 'JPY', 'foreign', true];
    }

    public function testABindingCannotActivateAnUnconnectedAmountBranch(): void
    {
        $reviewer = TestUser::createNewTestUser(static::getContainer()->get(Connection::class))->getUserId();
        $releaseId = $this->publish($this->graph($reviewer));

        $this->expectExceptionObject(PaymentTransferApprovalException::blocked('amount_branch_requires_both_paths'));

        static::getContainer()->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $releaseId, 0, 0, Context::createDefaultContext());
    }

    public function testBindingRejectsAnUndeclaredConditionField(): void
    {
        $reviewer = TestUser::createNewTestUser(static::getContainer()->get(Connection::class))->getUserId();
        $graph = str_replace('"field":"amount"', '"field":"recipient"', $this->conditionGraph($reviewer, $reviewer, $reviewer));
        $releaseId = $this->publish($graph);
        $this->expectExceptionObject(ApprovalFlowException::invalidNodeConfiguration(
            'core:condition',
            '1.0.0',
            '/nodes/3/config/branches/0/groups/0/0',
            'Unsupported condition for field "recipient" in payment:transfer@1.0.0.',
        ));

        static::getContainer()->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $releaseId, 0, 0, Context::createDefaultContext());
    }

    private function conditionGraph(string $finance, string $manager, string $foreign): string
    {
        $graph = static::getContainer()->get(GraphCodec::class)->decodeWritable(new DraftGraph($this->graph($finance, $manager)));
        $route = $graph->nodes[3];
        $route->type = 'core:condition';
        $route->config = (object) ['branches' => [[
            'id' => 'below',
            'label' => 'Routine domestic transfer',
            'groups' => [[['field' => 'amount', 'operator' => '<', 'value' => self::THRESHOLD, 'currencyField' => 'currency', 'currency' => 'CNY']]],
        ]]];
        $route->config->branches[] = [
            'id' => 'foreign-currency',
            'label' => 'Foreign currency',
            'groups' => [[['field' => 'currency', 'operator' => '!=', 'value' => 'CNY']]],
        ];
        $route->ports[2]->id = 'fallback';
        $foreignPort = clone $route->ports[2];
        $foreignPort->id = 'foreign-currency';
        $route->ports[] = $foreignPort;

        $foreignReview = clone $graph->nodes[1];
        $foreignReview->id = 'foreign';
        $foreignReview->config = clone $foreignReview->config;
        $foreignReview->config->assignees = [(object) ['kind' => 'core:users', 'userIds' => [$foreign]]];
        $graph->nodes[] = $foreignReview;

        $foreignEntry = clone $graph->connections[2];
        $foreignEntry->id = 'amount-foreign';
        $foreignEntry->sourcePort = $foreignPort->id;
        $foreignEntry->target = $foreignReview->id;
        $foreignExit = clone $graph->connections[1];
        $foreignExit->id = 'foreign-end';
        $foreignExit->source = $foreignReview->id;
        array_push($graph->connections, $foreignEntry, $foreignExit);
        foreach ($graph->connections as $connection) {
            if ($connection->source === $route->id && $connection->sourcePort === 'atOrAbove') {
                $connection->sourcePort = 'fallback';
            }
        }

        return json_encode($graph, \JSON_THROW_ON_ERROR);
    }

    private function publish(string $graphJson): string
    {
        $container = static::getContainer();
        $context = Context::createDefaultContext();
        $draft = $container->get(ApprovalDraftService::class)->create('Transfer amount approval', $graphJson, $context);
        $releases = $container->get(ApprovalReleaseService::class);

        return $releases->publish($draft->definitionId, $draft->revision, $releases->preview($draft, $draft->revision), $context)->id;
    }

    private function graph(string $finance, ?string $manager = null): string
    {
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(str_replace('finance-user', $finance, GraphFixture::json())));
        $route = clone $graph->nodes[1];
        $route->id = 'amount';
        $route->type = 'payment:transfer-amount';
        $route->config = (object) ['currency' => 'CNY', 'threshold' => self::THRESHOLD];
        $route->ports[1] = clone $route->ports[1];
        $route->ports[1]->id = 'below';
        $upperPort = clone $route->ports[1];
        $upperPort->id = 'atOrAbove';
        $route->ports[] = $upperPort;
        $graph->nodes[] = $route;

        [$incoming, $outgoing] = $graph->connections;
        $lowerRoute = clone $incoming;
        $lowerRoute->id = 'amount-below';
        $lowerRoute->source = 'amount';
        $lowerRoute->sourcePort = 'below';
        $graph->connections[] = $lowerRoute;
        $incoming->target = 'amount';

        if ($manager !== null) {
            $managerReview = clone $graph->nodes[1];
            $managerReview->id = 'manager';
            $managerReview->config = clone $managerReview->config;
            $managerReview->config->assignees = [(object) ['kind' => 'core:users', 'userIds' => [$manager]]];
            $graph->nodes[] = $managerReview;
            $graph->nodes[2]->ports[0]->cardinality = 'many';

            $upperRoute = clone $lowerRoute;
            $upperRoute->id = 'amount-upper';
            $upperRoute->sourcePort = 'atOrAbove';
            $upperRoute->target = 'manager';
            $managerOutgoing = clone $outgoing;
            $managerOutgoing->id = 'manager-end';
            $managerOutgoing->source = 'manager';
            array_push($graph->connections, $upperRoute, $managerOutgoing);
        }

        return json_encode($graph, \JSON_THROW_ON_ERROR);
    }
}
