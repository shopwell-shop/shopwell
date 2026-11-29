<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class ConditionPresence implements ConditionOperator
{
    public const FILLED = 'filled';
    public const NOT_FILLED = 'notFilled';

    public function operands(): array
    {
        return [self::FILLED => false, self::NOT_FILLED => false];
    }

    public function supports(object $rule, array $property): bool
    {
        return !isset($property['x-shopwell-condition']['currencyField']);
    }

    public function evaluate(object $rule, array $values, bool $unanswered): bool
    {
        $answer = $values[$rule->field] ?? null;
        $filled = $answer !== null && $answer !== '' && $answer !== [];

        return $rule->operator === self::FILLED ? $filled : !$filled;
    }
}
