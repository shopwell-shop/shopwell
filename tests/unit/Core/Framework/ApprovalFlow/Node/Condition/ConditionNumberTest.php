<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNumber;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type Comparison from ConditionNodeConfiguration
 *
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionNumber::class)]
class ConditionNumberTest extends TestCase
{
    /**
     * @param Comparison $rule
     * @param array<string, mixed> $form
     */
    #[DataProvider('comparisons')]
    public function testComparison(object $rule, array $form, bool $matches): void
    {
        static::assertSame($matches, ConditionNumber::matches($rule, $form, '{"properties":{"days":{"type":"number"}}}'));
    }

    public static function comparisons(): iterable
    {
        $threshold = (object) ['field' => 'days', 'operator' => '>=', 'value' => 2.5];
        yield 'at the decimal threshold' => [$threshold, ['days' => 2.5], true];
        yield 'just below the threshold' => [$threshold, ['days' => 2.499999999], false];
        yield 'whole number above a decimal threshold' => [$threshold, ['days' => 3], true];
        yield 'negative decimal below zero' => [(object) ['field' => 'days', 'operator' => '<', 'value' => 0], ['days' => -0.25], true];
        yield 'integer and decimal representations compare equal' => [(object) ['field' => 'days', 'operator' => '=', 'value' => 2], ['days' => 2.0], true];
        yield 'unanswered optional field does not satisfy inequality' => [(object) ['field' => 'days', 'operator' => '!=', 'value' => 0], [], false];

        $amount = (object) ['field' => 'amount', 'operator' => '>=', 'value' => 1251, 'currencyField' => 'unit', 'currency' => 'CNY'];
        yield 'same currency matches in minor units' => [$amount, ['amount' => 1251, 'unit' => 'CNY'], true];
        yield 'different currency does not match' => [$amount, ['amount' => 1251, 'unit' => 'USD'], false];
    }

    public function testMissingRequiredNumberCannotSelectTheDefaultReviewer(): void
    {
        $this->expectExceptionObject(ApprovalFlowException::invalidRequestForm('/days', 'Missing or invalid condition field.'));
        ConditionNumber::matches((object) ['field' => 'days', 'operator' => '!=', 'value' => 0], [], '{"properties":{"days":{"type":"number"}},"required":["days"]}');
    }
}
