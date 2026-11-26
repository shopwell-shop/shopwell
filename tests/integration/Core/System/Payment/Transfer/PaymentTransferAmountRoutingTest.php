<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\System\Payment\Transfer;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Api\Context\AdminApiSource;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingService;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftService;
use Shopwell\Core\Framework\ApprovalFlow\Graph\DraftGraph;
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
    public function testOnlyTheSelectedBranchCreatesATransferApprovalTask(int $amount, string $currency, bool $requiresManager): void
    {
        $container = static::getContainer();
        $connection = $container->get(Connection::class);
        $finance = TestUser::createNewTestUser($connection)->getUserId();
        $manager = TestUser::createNewTestUser($connection)->getUserId();
        $releaseId = $this->publish($this->graph($finance, $manager));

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
            'node_id' => $requiresManager ? 'manager' : 'review',
            'assignee_id' => $requiresManager ? $manager : $finance,
            'status' => 'pending',
        ]], $tasks);
    }

    public static function transfers(): iterable
    {
        yield 'below the threshold goes to finance' => [self::THRESHOLD - 1, 'CNY', false];
        yield 'exactly at the threshold goes to the manager' => [self::THRESHOLD, 'CNY', true];
        yield 'above the threshold goes to the manager' => [self::THRESHOLD + 1, 'CNY', true];
        yield 'a different currency goes to the manager' => [1, 'JPY', true];
    }

    public function testABindingCannotActivateAnUnconnectedAmountBranch(): void
    {
        $reviewer = TestUser::createNewTestUser(static::getContainer()->get(Connection::class))->getUserId();
        $releaseId = $this->publish($this->graph($reviewer));

        $this->expectExceptionObject(PaymentTransferApprovalException::blocked('amount_branch_requires_both_paths'));

        static::getContainer()->get(ApprovalBindingService::class)->activateRelease('payment:transfer', '1.0.0', $releaseId, 0, 0, Context::createDefaultContext());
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
