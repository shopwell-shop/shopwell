<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionChoiceSet;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionChoiceSet::class)]
class ConditionChoiceSetTest extends TestCase
{
    /**
     * @param list<string> $selection
     */
    #[DataProvider('selections')]
    public function testComparesStableOptionIds(array $selection, bool $any, bool $all): void
    {
        $operator = new ConditionChoiceSet();
        $values = ['transport' => $selection];
        $rule = (object) ['field' => 'transport', 'operator' => 'containsAny', 'value' => ['rail', 'air']];
        static::assertSame($any, $operator->evaluate($rule, $values, unanswered: false));
        $rule->operator = 'containsAll';
        static::assertSame($all, $operator->evaluate($rule, $values, unanswered: false));
    }

    public static function selections(): iterable
    {
        yield 'no selection' => [[], false, false];
        yield 'no overlap' => [['bus'], false, false];
        yield 'one matching ID' => [['air', 'bus'], true, false];
        yield 'all IDs in a different order with additional choices' => [['air', 'bus', 'rail'], true, true];
    }

    public function testBindsOnlyToMultipleChoiceFieldsContainingEveryConfiguredId(): void
    {
        $items = ['type' => 'string', 'oneOf' => [['const' => 'rail', 'title' => 'Train'], ['const' => 'air', 'title' => 'Plane']]];
        $rule = (object) ['field' => 'transport', 'operator' => 'containsAll', 'value' => ['rail', 'air']];
        $operator = new ConditionChoiceSet();
        static::assertFalse($operator->supports($rule, $items));
        static::assertTrue($operator->supports($rule, ['type' => 'array', 'items' => $items]));
        array_pop($items['oneOf']);
        static::assertFalse($operator->supports($rule, ['type' => 'array', 'items' => $items]));
    }
}
