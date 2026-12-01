<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Graph\Type\Loader;

use Opis\JsonSchema\Validator;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\CoreNodeType;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\NodeTypeSourceDirectory;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\YamlNodeTypeLoader;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\NodeEffectType;
use Shopwell\Core\Framework\ApprovalFlow\Node\Copy\CopyNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelJoinConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelSplitConfiguration;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Component\Filesystem\Exception\IOException;
use Symfony\Component\Filesystem\Filesystem;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(YamlNodeTypeLoader::class)]
class YamlNodeTypeLoaderTest extends TestCase
{
    public function testBlankLabelDoesNotBlockALoadableNode(): void
    {
        $filesystem = new Filesystem();
        $directory = sys_get_temp_dir() . '/approval-node-label-' . bin2hex(random_bytes(8));
        $filesystem->mkdir($directory);
        $filesystem->dumpFile($directory . '/node.json', '{"$id":"urn:test:node","type":"object"}');
        $filesystem->dumpFile($directory . '/node.yaml', "type: test:node\nversion: 1.0.0\nlabelSnippet: ''\nconfigurationSchema: node.json\nports: {in: input}\noutputPortsFrom: branches\nallowedEffects: [advance]");
        $loader = new YamlNodeTypeLoader($filesystem, [new NodeTypeSourceDirectory('test', $directory)]);

        try {
            $types = $loader->load();
            static::assertCount(1, $types);
            static::assertSame('', $types[0]->labelSnippet);
            static::assertSame('branches', $types[0]->outputPortsFrom);
        } finally {
            $filesystem->remove($directory);
        }
    }

    public function testLoadsBuiltInDeclarationsAndRetainsTheirSchemaArtifacts(): void
    {
        $directory = \dirname(__DIR__, 8) . '/src/Core/Framework/ApprovalFlow/Resources/node-types';
        $loader = new YamlNodeTypeLoader(new Filesystem(), [new NodeTypeSourceDirectory('core', $directory)]);

        $types = $loader->load();

        static::assertSame([
            CoreNodeType::APPROVAL => [NodeEffectType::RequestApproval],
            'core:condition' => [NodeEffectType::Advance],
            CopyNodeConfiguration::TYPE => [NodeEffectType::Advance],
            CoreNodeType::END => [NodeEffectType::Complete],
            ParallelJoinConfiguration::TYPE => [NodeEffectType::Wait, NodeEffectType::Advance],
            ParallelSplitConfiguration::TYPE => [NodeEffectType::OpenScope],
            CoreNodeType::START => [NodeEffectType::Advance],
            CoreNodeType::SUBFLOW => [NodeEffectType::CallSubflow, NodeEffectType::Advance],
        ], array_column($types, 'allowedEffects', 'type'));
        foreach ($types as $type) {
            static::assertSame('1.0.0', $type->version);
            static::assertStringStartsWith('core:', $type->source);
            static::assertSame(hash('sha256', $type->configurationSchema), $type->configurationSchemaHash);
            $schema = json_decode($type->configurationSchema, flags: \JSON_THROW_ON_ERROR);
            static::assertInstanceOf(\stdClass::class, $schema);
            static::assertSame('object', $schema->type);
        }
    }

    public function testBuiltInSchemasValidateTheirConfigurations(): void
    {
        $directory = \dirname(__DIR__, 8) . '/src/Core/Framework/ApprovalFlow/Resources/node-types';
        $loader = new YamlNodeTypeLoader(new Filesystem(), [new NodeTypeSourceDirectory('core', $directory)]);
        $examples = [
            'core:condition' => '{"branches":[{"id":"capital","label":"Capital","groups":[[{"field":"category","operator":"=","value":"hardware"}]]}]}',
            CopyNodeConfiguration::TYPE => '{"recipientIds":["0123456789abcdef0123456789abcdef"],"fields":[]}',
            'core:start' => '{"businessType":"payment:transfer"}',
            'core:end' => '{"outcome":"approved"}',
            'core:approval' => '{"assignees":[{"kind":"core:users","userIds":["reviewer"]}],"policy":{"kind":"core:all","reject":"veto"},"fields":[],"emptyAssignees":"incident"}',
            ParallelJoinConfiguration::TYPE => '{}',
            ParallelSplitConfiguration::TYPE => '{"joinNodeId":"join"}',
            'core:subflow' => '{"releaseId":"0123456789abcdef0123456789abcdef"}',
        ];
        $validator = new Validator();

        foreach ($loader->load() as $type) {
            $schema = json_decode($type->configurationSchema, flags: \JSON_THROW_ON_ERROR);
            $configuration = json_decode($examples[$type->type], flags: \JSON_THROW_ON_ERROR);

            static::assertTrue($validator->validate($configuration, $schema)->isValid(), $type->type);
            $invalid = $type->type === ParallelJoinConfiguration::TYPE ? (object) ['minimum' => 1] : new \stdClass();
            static::assertFalse($validator->validate($invalid, $schema)->isValid(), $type->type);
        }
    }

    #[DataProvider('invalidEffectsProvider')]
    public function testRejectsInvalidAllowedEffects(string $declaration, string $reason): void
    {
        $filesystem = new Filesystem();
        $directory = sys_get_temp_dir() . '/approval-effects-' . bin2hex(random_bytes(8));
        $filesystem->mkdir($directory);
        $filesystem->dumpFile($directory . '/node.json', '{"$id":"urn:test:node","type":"object"}');
        $filesystem->dumpFile($directory . '/node.yaml', "type: test:node\nversion: 1.0.0\nlabelSnippet: test.node\nconfigurationSchema: node.json\nports: {in: input}\n" . $declaration);
        $loader = new YamlNodeTypeLoader($filesystem, [new NodeTypeSourceDirectory('test', $directory)]);
        $this->expectExceptionObject(ApprovalFlowException::invalidNodeType('test:node.yaml', $reason));

        try {
            $loader->load();
        } finally {
            $filesystem->remove($directory);
        }
    }

    /**
     * @return iterable<string, array{string, string}>
     */
    public static function invalidEffectsProvider(): iterable
    {
        yield 'no implicit runtime permission' => ['', 'allowedEffects must be a nonempty list of effect types'];
        yield 'null is not permission' => ['allowedEffects: null', 'allowedEffects must be a nonempty list of effect types'];
        yield 'empty has no executable meaning' => ['allowedEffects: []', 'allowedEffects must be a nonempty list of effect types'];
        yield 'scalar is not a list' => ['allowedEffects: advance', 'allowedEffects must be a nonempty list of effect types'];
        yield 'numeric map is not a list' => ['allowedEffects: {0: advance}', 'allowedEffects must be a nonempty list of effect types'];
        yield 'named map is not a list' => ['allowedEffects: {entry: advance}', 'allowedEffects must be a nonempty list of effect types'];
        yield 'unknown operation is rejected' => ['allowedEffects: [send-money]', 'allowedEffects contains an unknown effect type'];
        yield 'wrong item type is rejected' => ['allowedEffects: [true]', 'allowedEffects contains an unknown effect type'];
        yield 'duplicates are rejected' => ['allowedEffects: [advance, advance]', 'allowedEffects must be a nonempty list of unique effect types'];
    }

    public function testMissingOptionalDirectoriesContributeNoTypes(): void
    {
        $loader = new YamlNodeTypeLoader(new Filesystem(), [new NodeTypeSourceDirectory('plugin:absent', __DIR__ . '/not-installed')]);

        static::assertSame([], $loader->load());
    }

    public function testReportsUnreadableDeclarationsWithTheirSource(): void
    {
        $cause = new IOException('Cannot read declaration.');
        $filesystem = static::createStub(Filesystem::class);
        $filesystem->method('exists')->willReturn(true);
        $filesystem->method('readFile')->willThrowException($cause);
        $loader = new YamlNodeTypeLoader($filesystem, [new NodeTypeSourceDirectory('test', __DIR__ . '/_fixtures/unknown-field')]);

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeType('test:review.yaml', 'declaration could not be read', $cause));
        $loader->load();
    }

    public function testBothSchemasMustResolveInsideTheDeclarationDirectory(): void
    {
        $directory = __DIR__ . '/_fixtures/draft-outside';
        $filesystem = static::createStub(Filesystem::class);
        $filesystem->method('exists')->willReturn(true);
        $filesystem->method('readFile')->willReturnOnConsecutiveCalls(
            "type: test:node\nversion: 1.0.0\nlabelSnippet: test.node\nconfigurationSchema: node.json\ndraftConfigurationSchema: draft.json\nports: {in: input}\nallowedEffects: [advance]",
            '{"$id":"urn:test:node","type":"object"}',
        );
        $filesystem->method('readlink')->willReturnMap([
            [$directory, true, '/declarations'],
            [$directory . '/node.json', true, '/declarations/node.json'],
            [$directory . '/draft.json', true, '/elsewhere/draft.json'],
        ]);
        $loader = new YamlNodeTypeLoader($filesystem, [new NodeTypeSourceDirectory('test', $directory)]);

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeType('test:review.yaml', 'draftConfigurationSchema must resolve to a JSON file beside the declaration'));
        $loader->load();
    }

    public function testRejectsUnknownDeclarationFieldsInsteadOfIgnoringTypos(): void
    {
        $loader = new YamlNodeTypeLoader(new Filesystem(), [new NodeTypeSourceDirectory('test', __DIR__ . '/_fixtures/unknown-field')]);

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeType('test:review.yaml', 'Unknown declaration field'));
        $loader->load();
    }

    public function testRejectsSchemaPathsOutsideTheDeclarationDirectory(): void
    {
        $loader = new YamlNodeTypeLoader(new Filesystem(), [new NodeTypeSourceDirectory('test', __DIR__ . '/_fixtures/outside-schema')]);

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeType('test:review.yaml', 'configurationSchema must name a JSON file beside the declaration'));
        $loader->load();
    }

    public function testRejectsDraftSchemaPathsOutsideTheDeclarationDirectory(): void
    {
        $loader = new YamlNodeTypeLoader(new Filesystem(), [new NodeTypeSourceDirectory('test', __DIR__ . '/_fixtures/draft-outside')]);

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeType('test:review.yaml', 'draftConfigurationSchema must name a JSON file beside the declaration'));
        $loader->load();
    }
}
