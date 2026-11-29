<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionColumnSum;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionColumnSum::class)]
class ConditionColumnSumTest extends TestCase
{
    /**
     * @param list<int|float|null> $cells
     */
    #[DataProvider('totals')]
    public function testComparesTheAnsweredCells(array $cells, string $comparison, int|float $threshold, bool $expected): void
    {
        $rows = array_map(static fn ($value) => $value === null ? new \stdClass() : (object) ['amount' => $value], $cells);
        $operand = (object) ['column' => 'amount', 'comparison' => $comparison, 'threshold' => $threshold];
        $rule = (object) ['field' => 'lines', 'operator' => ConditionColumnSum::NAME, 'value' => $operand];
        static::assertSame($expected, (new ConditionColumnSum())->evaluate($rule, ['lines' => $rows], unanswered: false));
    }

    public static function totals(): iterable
    {
        yield 'decimal equality' => [[0.1, 0.2], '=', 0.3, true];
        yield 'decimal comparison just above the total' => [[0.1, 0.2], '>=', 0.300001, false];
        yield 'positive and negative values cancel exactly' => [[9007199254740991, 0.1, -9007199254740991], '=', 0.1, true];
        yield 'zero is an answer' => [[null, 0], '=', 0, true];
        yield 'unanswered cells do not match a negative rule' => [[null, null], '!=', 1, false];
        yield 'empty list is not zero' => [[], '=', 0, false];
    }

    public function testBindsOnlyToNumericColumnsInTheFrozenForm(): void
    {
        $operator = new ConditionColumnSum();
        $items = ['type' => 'object', 'x-shopwell-columns' => ['amount'], 'properties' => ['amount' => ['type' => 'number']]];
        $rule = (object) ['field' => 'lines', 'operator' => ConditionColumnSum::NAME, 'value' => (object) ['column' => 'amount', 'comparison' => '=', 'threshold' => 0]];
        static::assertTrue($operator->supports($rule, ['type' => 'array', 'items' => $items]));
        $items['properties']['amount']['type'] = 'string';
        static::assertFalse($operator->supports($rule, ['type' => 'array', 'items' => $items]));
        static::assertFalse($operator->evaluate($rule, [], unanswered: true));
    }
}
