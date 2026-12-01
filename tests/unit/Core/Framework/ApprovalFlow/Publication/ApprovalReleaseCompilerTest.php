<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\EndExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\AllApprovalPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\ApprovalAssigneeSource;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\UserAssigneeSource;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\ApprovalTimeoutPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\OverdueApprovalTask;
use Shopwell\Core\Framework\ApprovalFlow\Graph\DraftGraph;
use Shopwell\Core\Framework\ApprovalFlow\Publication\ApprovalReleaseCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Publication\Artifact\ArtifactManifestLoader;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\EnvTestBehaviour;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Graph\_fixtures\GraphFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures\FinanceNodeCompiler;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures\FinanceNodeExecutor;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures\PublicationFixture;
use Symfony\Component\Config\FileLocator;
use Symfony\Component\DependencyInjection\ContainerBuilder;
use Symfony\Component\DependencyInjection\Exception\EnvNotFoundException;
use Symfony\Component\DependencyInjection\Loader\PhpFileLoader;
use Symfony\Component\Filesystem\Filesystem;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ApprovalReleaseCompiler::class)]
class ApprovalReleaseCompilerTest extends TestCase
{
    use EnvTestBehaviour;

    private Filesystem $filesystem;

    private string $directory;

    protected function setUp(): void
    {
        $this->filesystem = new Filesystem();
        $this->directory = sys_get_temp_dir() . '/approval-publication-' . bin2hex(random_bytes(8));
        $this->filesystem->mkdir($this->directory);
    }

    protected function tearDown(): void
    {
        $this->filesystem->remove($this->directory);
    }

    public function testContainerTracksSchemasEmbeddedInTheReleaseCompiler(): void
    {
        $framework = \dirname(__DIR__, 6) . '/src/Core/Framework';
        $container = new ContainerBuilder();
        (new PhpFileLoader($container, new FileLocator($framework . '/DependencyInjection')))->load('approval-flow.php');
        $resources = array_map(strval(...), $container->getResources());

        static::assertContains($framework . '/ApprovalFlow/Resources/schema/graph/1.0.0/approval-graph.schema.json', $resources);
        static::assertContains($framework . '/ApprovalFlow/Resources/schema/publication/1.0.0/artifact-manifest.schema.json', $resources);
    }

    public function testPublicationAssemblyRequiresDeploymentConfiguration(): void
    {
        $this->setEnvVars(['APPROVAL_FLOW_ARTIFACT_MANIFEST' => null]);
        $container = new ContainerBuilder();
        $container->register('filesystem', Filesystem::class);
        (new PhpFileLoader($container, new FileLocator(\dirname(__DIR__, 6) . '/src/Core/Framework/DependencyInjection')))->load('approval-flow.php');
        $path = $container->getDefinition(ArtifactManifestLoader::class)->getArgument(4);
        static::assertIsString($path);
        $this->expectException(EnvNotFoundException::class);

        $container->resolveEnvPlaceholders($path, true);
    }

    public function testRealAssemblyFreezesTheExactUsedServicesAndArtifactBytes(): void
    {
        $compiler = $this->compiler();

        $release = $compiler->compile(new DraftGraph(GraphFixture::json()));

        $dependencies = json_decode($release->dependenciesJson, associative: true, flags: \JSON_THROW_ON_ERROR);
        static::assertContains(UserAssigneeSource::class, array_column($dependencies['services'], 'class'));
        static::assertContains(EndExecutor::class, array_column($dependencies['services'], 'class'));
        static::assertSame(hash('sha256', $this->filesystem->readFile($this->directory . '/core.artifact')), $dependencies['artifacts'][0]['sha256']);
        static::assertSame($release->hash, $compiler->compile(new DraftGraph(str_replace('    ', '', GraphFixture::json())))->hash);
        static::assertSame(GraphFixture::codec()->decodeDraft(GraphFixture::json())->json, $release->graphJson);
    }

    public function testBusinessServicesAreFrozenThroughTheirOwnTaggedAssembly(): void
    {
        $path = PublicationFixture::writeManifest($this->filesystem, $this->directory, [FinanceNodeCompiler::class, FinanceNodeExecutor::class]);
        $container = PublicationFixture::container($path);
        PublicationFixture::registerFinanceNode($container);
        $container->compile();
        $compiler = $container->get(ApprovalReleaseCompiler::class);
        static::assertInstanceOf(ApprovalReleaseCompiler::class, $compiler);
        $graph = $this->filesystem->readFile(__DIR__ . '/../Graph/_fixtures/finance-transfer.json');

        $release = $compiler->compile(new DraftGraph($graph));

        $dependencies = json_decode($release->dependenciesJson, associative: true, flags: \JSON_THROW_ON_ERROR);
        static::assertContains(FinanceNodeCompiler::class, array_column($dependencies['services'], 'class'));
        static::assertContains(FinanceNodeExecutor::class, array_column($dependencies['services'], 'class'));
        static::assertContains(AllApprovalPolicy::class, array_column($dependencies['services'], 'class'));
        static::assertContains(UserAssigneeSource::class, array_column($dependencies['services'], 'class'));
    }

    public function testPublicationPinsARegisteredAssigneeSourceWithoutResolvingIt(): void
    {
        $manifest = PublicationFixture::writeManifest($this->filesystem, $this->directory, [FinanceReviewerSource::class]);
        $container = PublicationFixture::container($manifest);
        $container->register(FinanceReviewerSource::class)->addTag('approval_flow.assignee_source', ['identity' => 'finance:reviewer@2.0.0']);
        $container->compile();
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(GraphFixture::json()));
        $graph->nodes[1]->config->assignees = [['kind' => 'finance:reviewer', 'version' => '2.0.0', 'options' => ['team' => 'treasury']]];
        $compiler = $container->get(ApprovalReleaseCompiler::class);
        static::assertInstanceOf(ApprovalReleaseCompiler::class, $compiler);

        $release = $compiler->compile(new DraftGraph(json_encode($graph, \JSON_THROW_ON_ERROR)));

        $dependencies = json_decode($release->dependenciesJson, associative: true, flags: \JSON_THROW_ON_ERROR);
        static::assertNotContains(UserAssigneeSource::class, array_column($dependencies['services'], 'class'));
        static::assertContains(FinanceReviewerSource::class, array_column($dependencies['services'], 'class'));
        $plan = json_decode($release->nodePlanJson, associative: true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame([['identity' => 'finance:reviewer@2.0.0', 'optionsJson' => '{"team":"treasury"}']], $plan['nodes'][1]['configuration']['sources']);
    }

    public function testPublicationRequiresOnlyTheSelectedTimeoutHandlerArtifact(): void
    {
        $manifest = PublicationFixture::writeManifest($this->filesystem, $this->directory);
        $container = PublicationFixture::container($manifest);
        $container->register(FinanceTimeoutReminder::class)->addTag('approval_flow.timeout_policy', ['type' => 'finance:remind']);
        $container->compile();
        $compiler = $container->get(ApprovalReleaseCompiler::class);
        static::assertInstanceOf(ApprovalReleaseCompiler::class, $compiler);

        $draft = new DraftGraph(GraphFixture::json());
        $withoutTimeout = $compiler->compile($draft);
        $graph = GraphFixture::codec()->decodeWritable($draft);
        $graph->nodes[1]->config->timeout = ['minutes' => 5, 'policy' => 'finance:remind'];
        $withTimeout = new DraftGraph(json_encode($graph, \JSON_THROW_ON_ERROR));

        PublicationFixture::writeManifest($this->filesystem, $this->directory, [FinanceTimeoutReminder::class]);
        $release = $compiler->compile($withTimeout);
        $dependencies = json_decode($release->dependenciesJson, associative: true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame(['approval_flow.timeout_policy/finance:remind' => FinanceTimeoutReminder::class], $dependencies['bindings']);
        static::assertContains(FinanceTimeoutReminder::class, array_column($dependencies['services'], 'class'));
        static::assertSame($withoutTimeout->hash, $compiler->compile($draft)->hash);

        PublicationFixture::writeManifest($this->filesystem, $this->directory);
        $this->expectExceptionObject(ApprovalFlowException::artifactServiceNotFound(FinanceTimeoutReminder::class));
        $compiler->compile($withTimeout);
    }

    public function testMissingExactExecutorArtifactPreventsPublicationPreparation(): void
    {
        $compiler = $this->compiler();
        $path = $this->directory . '/manifest.json';
        $manifest = json_decode($this->filesystem->readFile($path), associative: true, flags: \JSON_THROW_ON_ERROR);
        $manifest['services'] = array_values(array_filter($manifest['services'], static fn (array $service): bool => $service['class'] !== EndExecutor::class));
        $this->filesystem->dumpFile($path, json_encode($manifest, \JSON_THROW_ON_ERROR));
        $this->expectExceptionObject(ApprovalFlowException::artifactServiceNotFound(EndExecutor::class));

        $compiler->compile(new DraftGraph(GraphFixture::json()));
    }

    public function testChangedCodeArtifactChangesTheFullPublicationHash(): void
    {
        $compiler = $this->compiler();
        $first = $compiler->compile(new DraftGraph(GraphFixture::json()));
        $path = $this->directory . '/manifest.json';
        $manifest = json_decode($this->filesystem->readFile($path), associative: true, flags: \JSON_THROW_ON_ERROR);
        $this->filesystem->dumpFile($this->directory . '/core.artifact', 'A different synthetic deployment.');
        $manifest['artifacts'][0]['sha256'] = hash('sha256', 'A different synthetic deployment.');
        $this->filesystem->dumpFile($path, json_encode($manifest, \JSON_THROW_ON_ERROR));

        $second = $compiler->compile(new DraftGraph(GraphFixture::json()));

        static::assertSame($first->nodePlanJson, $second->nodePlanJson);
        static::assertNotSame($first->hash, $second->hash);
    }

    public function testChangedGraphCannotKeepAnEarlierPublicationHash(): void
    {
        $compiler = $this->compiler();
        $first = $compiler->compile(new DraftGraph(GraphFixture::json()));

        $second = $compiler->compile(new DraftGraph(str_replace('"outcome": "approved"', '"outcome": "rejected"', GraphFixture::json())));

        static::assertSame($first->dependenciesJson, $second->dependenciesJson);
        static::assertNotSame($first->hash, $second->hash);
    }

    private function compiler(): ApprovalReleaseCompiler
    {
        $container = PublicationFixture::container(PublicationFixture::writeManifest($this->filesystem, $this->directory));
        $container->compile();
        $compiler = $container->get(ApprovalReleaseCompiler::class);
        static::assertInstanceOf(ApprovalReleaseCompiler::class, $compiler);

        return $compiler;
    }
}

/**
 * @internal
 */
#[Package('framework')]
final class FinanceReviewerSource implements ApprovalAssigneeSource
{
    public function getConfigurationSchema(): string
    {
        return '{"type":"object","properties":{"team":{"type":"string"}},"required":["team"]}';
    }

    public function resolve(\stdClass $options, NodeExecutionContext $context): array
    {
        throw new \LogicException('Reviewers are resolved at node entry.');
    }
}

/**
 * @internal
 */
#[Package('framework')]
final class FinanceTimeoutReminder implements ApprovalTimeoutPolicy
{
    public function onTimeout(OverdueApprovalTask $task, Context $context): void
    {
        throw new \LogicException('Reminders are delivered only when the task is overdue.');
    }
}
