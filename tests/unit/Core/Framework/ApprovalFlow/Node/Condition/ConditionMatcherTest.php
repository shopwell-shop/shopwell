<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionMatcher;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionOperator;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type Comparison from ConditionOperator
 *
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionMatcher::class)]
class ConditionMatcherTest extends TestCase
{
    /**
     * @param Comparison $rule
     */
    #[DataProvider('unansweredComparisons')]
    public function testOnlyOmittedOptionalFieldsCanFallThrough(object $rule, string $property): void
    {
        $optional = '{"properties":{"field":' . $property . '}}';
        $matcher = new ConditionMatcher(new NodeExecutionContext(formSchemaJson: $optional), ConditionOperatorFixture::registry());
        static::assertFalse($matcher->matchesAll([$rule]));

        $required = '{"properties":{"field":' . $property . '},"required":["field"]}';
        $matcher = new ConditionMatcher(new NodeExecutionContext(formSchemaJson: $required), ConditionOperatorFixture::registry());
        $this->expectException(ApprovalFlowException::class);
        $matcher->matchesAll([$rule]);
    }

    public static function unansweredComparisons(): iterable
    {
        yield 'an unanswered number is not unequal' => [(object) ['field' => 'field', 'operator' => '!=', 'value' => 0], '{"type":"number"}'];
        yield 'an unanswered boolean does not mean no' => [(object) ['field' => 'field', 'operator' => '=', 'value' => false], '{"type":"boolean"}'];
        yield 'an unanswered text field does not satisfy equality' => [(object) ['field' => 'field', 'operator' => '=', 'value' => 'rail'], '{"type":"string","x-shopwell-condition":{"operators":["="]}}'];
        yield 'an unanswered text field does not satisfy inequality' => [(object) ['field' => 'field', 'operator' => '!=', 'value' => 'rail'], '{"type":"string","x-shopwell-condition":{"operators":["!="]}}'];
        yield 'an unanswered date is not before the deadline' => [(object) ['field' => 'field', 'operator' => 'before', 'value' => '2028-03-01'], '{"type":"string","format":"date"}'];
    }
}
