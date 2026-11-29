<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionScalar;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionScalar::class)]
class ConditionScalarTest extends TestCase
{
    public function testBooleanEqualityRequiresAnExplicitBooleanAnswer(): void
    {
        $operator = new ConditionScalar();
        $rule = (object) ['field' => 'seal', 'operator' => '=', 'value' => false];

        static::assertTrue($operator->supports($rule, ['type' => 'boolean']));
        static::assertTrue($operator->evaluate($rule, ['seal' => false], unanswered: false));
        static::assertFalse($operator->evaluate($rule, ['seal' => true], unanswered: false));
        static::assertFalse($operator->evaluate($rule, [], unanswered: true));
    }
}
