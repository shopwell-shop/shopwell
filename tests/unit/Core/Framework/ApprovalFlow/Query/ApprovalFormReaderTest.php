<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Query;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalFormReader;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ApprovalFormReader::class)]
class ApprovalFormReaderTest extends TestCase
{
    private const CONTRACT = '{"nodeTypes":[{"type":"core:approval","version":"1.0.0","allowedEffects":["requestApproval"]}]}';

    public function testOnlyGrantedFieldsAreReturnedAndJsonShapesRemainIntact(): void
    {
        $plan = '{"nodes":[{"nodeId":"review","type":"core:approval","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.amount","access":"readOnly"},{"field":"form.empty","access":"readOnly"},{"field":"form.items","access":"editable"},{"field":"form.secret","access":"hidden"}]}}]}';

        $form = (new ApprovalFormReader())->read('{"amount":0,"empty":{},"items":[],"secret":"private","unspecified":false}', ['release' => ['contractJson' => self::CONTRACT, 'nodePlanJson' => $plan, 'nodeIds' => ['review']]]);

        static::assertSame('{"amount":0,"empty":{},"items":[]}', json_encode($form, \JSON_THROW_ON_ERROR));
    }

    public function testNestedObjectGrantsDoNotExposeTheirSiblings(): void
    {
        $plan = '{"nodes":[{"nodeId":"review","type":"core:approval","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.address.city","access":"readOnly"}]}}]}';

        $form = (new ApprovalFormReader())->read('{"address":{"city":"Shanghai","street":"private"},"address.city":"another-secret"}', ['release' => ['contractJson' => self::CONTRACT, 'nodePlanJson' => $plan, 'nodeIds' => ['review']]]);

        static::assertSame('{"address":{"city":"Shanghai"}}', json_encode($form, \JSON_THROW_ON_ERROR));
    }

    public function testExplicitHiddenRulesWinOverParentGrants(): void
    {
        $plan = '{"nodes":[{"nodeId":"review","type":"core:approval","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.address","access":"readOnly"},{"field":"form.address.street","access":"hidden"},{"field":"form.items","access":"readOnly"},{"field":"form.items.secret","access":"hidden"}]}}]}';

        $form = (new ApprovalFormReader())->read('{"address":{"city":"Shanghai","street":"private"},"items":[{"secret":"private"}]}', ['release' => ['contractJson' => self::CONTRACT, 'nodePlanJson' => $plan, 'nodeIds' => ['review']]]);

        static::assertSame('{"address":{"city":"Shanghai"}}', json_encode($form, \JSON_THROW_ON_ERROR));
    }

    public function testAVisibleChildCannotReopenAHiddenParent(): void
    {
        $plan = '{"nodes":[{"nodeId":"review","type":"core:approval","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.address","access":"hidden"},{"field":"form.address.city","access":"readOnly"}]}}]}';

        $form = (new ApprovalFormReader())->read('{"address":{"city":"Shanghai","street":"private"}}', ['release' => ['contractJson' => self::CONTRACT, 'nodePlanJson' => $plan, 'nodeIds' => ['review']]]);

        static::assertSame('{}', json_encode($form, \JSON_THROW_ON_ERROR));
    }

    public function testUnassignedAndUnsupportedNodesCannotGrantFieldAccess(): void
    {
        $plan = '{"nodes":[{"nodeId":"other","type":"core:approval","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.secret","access":"readOnly"}]}},{"nodeId":"custom","type":"finance:review","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.secret","access":"readOnly"}]}}]}';

        static::assertSame('{}', json_encode((new ApprovalFormReader())->read('{"secret":"private"}', ['release' => ['contractJson' => self::CONTRACT, 'nodePlanJson' => $plan, 'nodeIds' => ['custom']]]), \JSON_THROW_ON_ERROR));
    }

    public function testOnlyTheDeclaredApprovalVersionCanGrantParticipantAccess(): void
    {
        $contract = '{"nodeTypes":[{"type":"legal:review","version":"1.0.0","allowedEffects":["advance"]},{"type":"legal:review","version":"2.0.0","allowedEffects":["requestApproval"]}]}';
        $plan = '{"nodes":[{"nodeId":"route","type":"legal:review","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.internal","access":"readOnly"}]}},{"nodeId":"review","type":"legal:review","typeVersion":"2.0.0","configuration":{"fields":[{"field":"form.contract","access":"readOnly"},{"field":"form.unknown","access":"unsupported"}]}}]}';
        $assignments = ['release' => ['contractJson' => $contract, 'nodePlanJson' => $plan, 'nodeIds' => ['route', 'review']]];

        $form = (new ApprovalFormReader())->read('{"contract":"signed","internal":true,"unknown":true}', $assignments);

        static::assertEquals((object) ['contract' => 'signed'], $form);
    }

    public function testAHiddenRuleIsNotOverriddenByAnotherAssignedNode(): void
    {
        $plan = '{"nodes":[{"nodeId":"first","type":"core:approval","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.secret","access":"hidden"}]}},{"nodeId":"second","type":"core:approval","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.secret","access":"readOnly"}]}}]}';

        static::assertSame('{}', json_encode((new ApprovalFormReader())->read('{"secret":"private"}', ['release' => ['contractJson' => self::CONTRACT, 'nodePlanJson' => $plan, 'nodeIds' => ['first', 'second']]]), \JSON_THROW_ON_ERROR));
    }

    public function testParentAndSubflowUseTheirOwnReleaseForTheSameNodeId(): void
    {
        $parent = '{"nodes":[{"nodeId":"review","type":"core:approval","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.amount","access":"readOnly"},{"field":"form.recipient","access":"hidden"}]}}]}';
        $child = '{"nodes":[{"nodeId":"review","type":"legal:review","typeVersion":"2.0.0","configuration":{"fields":[{"field":"form.purpose","access":"readOnly"},{"field":"form.recipient","access":"readOnly"}]}}]}';
        $assignments = [
            'parent' => ['contractJson' => self::CONTRACT, 'nodePlanJson' => $parent, 'nodeIds' => ['review']],
            'child' => [
                'contractJson' => '{"nodeTypes":[{"type":"legal:review","version":"2.0.0","allowedEffects":["requestApproval"]}]}',
                'nodePlanJson' => $child,
                'nodeIds' => ['review'],
            ],
        ];

        $form = (new ApprovalFormReader())->read('{"purpose":"Contract renewal","amount":100,"recipient":"Private"}', $assignments);

        static::assertEquals((object) ['purpose' => 'Contract renewal', 'amount' => 100], $form);
    }

    public function testNumericObjectKeysDoNotBecomeArrayOffsets(): void
    {
        $plan = '{"nodes":[{"nodeId":"review","type":"core:approval","typeVersion":"1.0.0","configuration":{"fields":[{"field":"form.1","access":"readOnly"},{"field":"form.report.2026.amount","access":"readOnly"}]}}]}';

        $form = (new ApprovalFormReader())->read('{"1":false,"secret":null,"report":{"2026":{"amount":100,"secret":true}}}', ['release' => ['contractJson' => self::CONTRACT, 'nodePlanJson' => $plan, 'nodeIds' => ['review']]]);

        static::assertSame('{"1":false,"report":{"2026":{"amount":100}}}', json_encode($form, \JSON_THROW_ON_ERROR));
    }

    public function testSectionMetadataContainsOnlyVisibleSubmittedFieldKeys(): void
    {
        $schema = '{"x-shopwell-layout":[["account","currency"],["memo"]],"x-shopwell-sections":[{"id":"payment","title":"Payment","rowCount":1},{"id":"internal","title":"Internal","rowCount":1}]}';
        static::assertSame(
            [['id' => 'payment', 'title' => 'Payment', 'fields' => ['currency']]],
            (new ApprovalFormReader())->sections((object) ['currency' => null], $schema),
        );
    }

    public function testLabelsDescribeOnlyFieldsPresentInTheVisibleForm(): void
    {
        $schema = '{"properties":{"amount":{"title":"Amount (minor units)","x-shopwell-label-snippet":"finance.amount"},"address":{"properties":{"city":{"title":"City"},"street":{"title":"Hidden street"}}},"secret":{"title":"Secret"}}}';
        $form = json_decode('{"amount":0,"address":{"city":"Shanghai"},"note":null}', flags: \JSON_THROW_ON_ERROR);
        static::assertInstanceOf(\stdClass::class, $form);

        $labels = (new ApprovalFormReader())->labels($form, $schema);

        static::assertSame(['title' => 'Amount (minor units)', 'labelSnippet' => 'finance.amount'], $labels->{'form.amount'});
        static::assertSame(['title' => 'City', 'labelSnippet' => null], $labels->{'form.address.city'});
        static::assertFalse(property_exists($labels, 'form.secret'));
        static::assertFalse(property_exists($labels, 'form.address.street'));
    }

    public function testControlDescriptorsOnlyAccompanyVisibleFields(): void
    {
        $schema = '{"properties":{"department":{"x-shopwell-control":"org:department@1.0.0"},"secret":{"x-shopwell-control":"org:private@1.0.0"}}}';
        $labels = (new ApprovalFormReader())->labels((object) ['department' => 'office'], $schema);

        static::assertSame('org:department@1.0.0', $labels->{'form.department'}['control']);
        static::assertFalse(property_exists($labels, 'form.secret'));
    }

    public function testColumnTotalsDistinguishUnansweredFromZero(): void
    {
        $items = ['x-shopwell-columns' => ['hours'], 'properties' => ['hours' => ['type' => 'number', 'x-shopwell-show-total' => true]]];
        $schema = json_encode(['properties' => ['days' => ['items' => $items]]], \JSON_THROW_ON_ERROR);
        $reader = new ApprovalFormReader();
        foreach ([null, 0] as $hours) {
            $row = $hours === null ? new \stdClass() : (object) ['hours' => $hours];
            $labels = $reader->labels((object) ['days' => [$row]], $schema);
            static::assertSame($hours === null ? null : '0', $labels->{'form.days'}['columns'][0]['total']);
        }
    }

    public function testChoiceLabelsOnlyDescribeTheVisibleSelection(): void
    {
        $choices = ['oneOf' => [['const' => 'rail', 'title' => 'Train'], ['const' => 'air', 'title' => 'Flight']]];
        $schema = json_encode(['properties' => ['travel' => ['items' => $choices], 'hidden' => $choices]], \JSON_THROW_ON_ERROR);
        $labels = (new ApprovalFormReader())->labels((object) ['travel' => ['rail']], $schema);

        static::assertSame(['Train'], $labels->{'form.travel'}['selectedLabels']);
        static::assertFalse(property_exists($labels, 'form.hidden'));
    }

    public function testBooleanPropertySchemasUseFieldNamesForNestedLabels(): void
    {
        $form = (object) ['open' => (object) ['note' => 'Visible']];

        $labels = (new ApprovalFormReader())->labels($form, '{"properties":{"open":true}}');

        static::assertSame(['title' => 'open', 'labelSnippet' => null], $labels->{'form.open'});
        static::assertSame(['title' => 'note', 'labelSnippet' => null], $labels->{'form.open.note'});
    }
}
