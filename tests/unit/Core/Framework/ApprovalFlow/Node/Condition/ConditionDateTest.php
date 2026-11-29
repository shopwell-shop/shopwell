<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionDate;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type Comparison from ConditionNodeConfiguration
 *
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionDate::class)]
class ConditionDateTest extends TestCase
{
    /**
     * @param Comparison $rule
     */
    #[DataProvider('calendarDays')]
    public function testComparesCalendarDays(object $rule, string $day, bool $expected): void
    {
        static::assertSame($expected, ConditionDate::matches($rule, $day));
    }

    public static function calendarDays(): iterable
    {
        $before = (object) ['field' => 'day', 'operator' => 'before', 'value' => '2028-03-01'];
        yield 'leap day precedes March' => [$before, '2028-02-29', true];
        yield 'before excludes the boundary' => [$before, '2028-03-01', false];
        $on = (object) ['field' => 'day', 'operator' => 'on', 'value' => '2028-02-29'];
        yield 'exact day' => [$on, '2028-02-29', true];
        yield 'different day' => [$on, '2028-02-28', false];
        $after = (object) ['field' => 'day', 'operator' => 'after', 'value' => '2027-12-31'];
        yield 'first day of the next year' => [$after, '2028-01-01', true];
        yield 'after excludes the boundary' => [$after, '2027-12-31', false];
    }

    public function testRejectsImpossibleDaysAndTimestamps(): void
    {
        static::assertFalse(ConditionDate::isValid('2027-02-29'));
        static::assertFalse(ConditionDate::isValid('2028-02-29T00:00:00Z'));
        static::assertFalse(ConditionDate::isValid("2028-02-29\n"));
    }
}
