<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Diagnostics;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphDiagnostics;
use Shopwell\Core\Framework\ApprovalFlow\Graph\DraftGraph;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\NodeTypeLoader;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\NodeEffectType;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Specification\NodeTypeSpecification;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Graph\_fixtures\GraphFixture;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(GraphDiagnostics::class)]
class GraphDiagnosticsTest extends TestCase
{
    public function testBrokenPluginSchemaFailsWithItsDeclarationSource(): void
    {
        $loader = new class implements NodeTypeLoader {
            public function load(): array
            {
                return [new NodeTypeSpecification('finance:review', '1.0.0', 'finance.review', 'finance:review.yaml', '{"$id":"urn:finance:broken","type":"object","properties":false}', ['in' => 'input', 'out' => 'output'], [NodeEffectType::Advance])];
            }
        };
        $json = str_replace('core:approval', 'finance:review', GraphFixture::json());

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeType('finance:review.yaml', 'configuration schema cannot be evaluated'));
        GraphFixture::diagnostics([$loader])->analyze(new DraftGraph($json));
    }

    public function testUnsafeJsonNumbersAreRejectedBeforeCanonicalization(): void
    {
        $json = str_replace('"x": 0', '"x": 9007199254740993', GraphFixture::json());
        $report = GraphFixture::diagnostics()->analyze(new DraftGraph($json));

        static::assertFalse($report->isWritable());
        static::assertSame('unsafe_number', $report->violations[0]->code);
        static::assertSame('/nodes/0/position/x', $report->violations[0]->path);
    }

    #[DataProvider('structuralDefectProvider')]
    public function testReportsStructuralDefectsWithoutMutatingTheSource(string $search, string $replacement, string $code, string $path): void
    {
        $json = str_replace($search, $replacement, GraphFixture::json());
        $report = GraphFixture::diagnostics()->analyze(new DraftGraph($json));

        static::assertFalse($report->isWritable());
        static::assertSame($code, $report->violations[0]->code);
        static::assertSame($path, $report->violations[0]->path);
    }

    /**
     * @return iterable<string, array{string, string, string, string}>
     */
    public static function structuralDefectProvider(): iterable
    {
        yield 'duplicate connection identity' => ['"id": "review-end"', '"id": "start-review"', 'duplicate_connection', '/connections/1/id'];
        yield 'missing port reference' => ['"targetPort": "in"', '"targetPort": "gone"', 'dangling_port', '/connections/0/targetPort'];
        yield 'input used as source' => ['"sourcePort": "out"', '"sourcePort": "in"', 'dangling_port', '/connections/0/sourcePort'];
        yield 'wrong declared direction' => ['"direction": "input"', '"direction": "output"', 'invalid_port', '/nodes/1/ports/0'];
        yield 'layout references missing node' => ['"nodeId": "review"', '"nodeId": "gone"', 'invalid_layout_reference', '/layout/nodes/0/nodeId'];
        yield 'map replaced by list' => ['"extensions": {}', '"extensions": []', 'schema_type', '/nodes/0/extensions'];
        yield 'invalid filled configuration' => ['"emptyAssignees": "incident"', '"emptyAssignees": null', 'schema_enum', '/nodes/1/config/emptyAssignees'];
    }

    #[DataProvider('configuredOutputs')]
    public function testConfiguredOutputsMustHaveDistinctIdsAndDestinations(string $rules, ?string $code, bool $writable): void
    {
        $loader = new class implements NodeTypeLoader {
            public function load(): array
            {
                return [new NodeTypeSpecification('purchase:budget', '1.0.0', 'purchase.budget', 'purchase:budget.yaml', '{"$id":"urn:purchase:budget","type":"object"}', ['in' => 'input'], [NodeEffectType::Advance], outputPortsFrom: 'rules')];
            }
        };
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(GraphFixture::json()));
        $node = $graph->nodes[1];
        $node->type = 'purchase:budget';
        $node->config = (object) ['rules' => json_decode($rules, flags: \JSON_THROW_ON_ERROR)];
        if ($code === 'branch_output_connection') {
            $extra = clone $node->ports[1];
            $extra->id = 'other';
            $node->ports[] = $extra;
        }

        $report = GraphFixture::diagnostics([$loader])->analyzePayload($graph);

        static::assertSame($writable, $report->isWritable());
        static::assertSame($code, $report->violations[0]->code ?? null);
    }

    public static function configuredOutputs(): iterable
    {
        yield 'configured output reaches the end' => ['[{"id":"out"}]', null, true];
        yield 'present null is not a list' => ['null', 'invalid_port_list', false];
        yield 'IDs cannot overwrite a fixed input' => ['[{"id":"in"}]', 'invalid_output_id', false];
        yield 'two conditions claim the same output' => ['[{"id":"out"},{"id":"out"}]', 'invalid_output_id', false];
        yield 'an output was removed from the configuration only' => ['[]', 'invalid_port', false];
        yield 'unconnected output can be saved in a draft' => ['[{"id":"out"},{"id":"other"}]', 'branch_output_connection', true];
    }

    public function testCompleteLinearGraphHasNoGraphViolations(): void
    {
        $graph = GraphFixture::codec()->decodeDraft(GraphFixture::json());

        static::assertSame([], GraphFixture::diagnostics()->analyze($graph)->violations);
    }

    public function testIncompleteConfigurationIsDifferentFromMissingCapability(): void
    {
        $codec = GraphFixture::codec();
        $incomplete = $codec->decodeDraft(str_replace('"outcome": "approved"', '', GraphFixture::json()));
        $missing = $codec->decodeDraft(str_replace('core:approval', 'finance:missing', GraphFixture::json()));

        $draftReport = GraphFixture::diagnostics()->analyze($incomplete);
        $missingReport = GraphFixture::diagnostics()->analyze($missing);
        static::assertSame('draft', $draftReport->violations[0]->category->value);
        static::assertTrue($draftReport->isWritable());
        static::assertSame('capability', $missingReport->violations[0]->category->value);
        static::assertFalse($missingReport->isWritable());
    }

    public function testDanglingConnectionHasAnExactPathAndIsNeverRepaired(): void
    {
        $json = str_replace('"target": "review"', '"target": "gone"', GraphFixture::json());
        $graph = new DraftGraph($json);
        $report = GraphFixture::diagnostics()->analyze($graph);

        static::assertSame('dangling_node', $report->violations[0]->code);
        static::assertSame('/connections/0/target', $report->violations[0]->path);
        static::assertFalse($report->isWritable());
        static::assertSame($json, $graph->json);
    }

    public function testArbitraryCycleBlocksCompletenessButRemainsEditable(): void
    {
        $json = str_replace('"target": "end"', '"target": "review"', GraphFixture::json());
        $report = GraphFixture::diagnostics()->analyze(new DraftGraph($json));

        static::assertContains('cycle', array_column($report->violations, 'code'));
        static::assertTrue($report->isWritable());
    }
}
