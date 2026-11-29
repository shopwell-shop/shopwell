<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Opis\JsonSchema\Formats\DateTimeFormats;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type Comparison from ConditionOperator
 *
 * @internal
 */
#[Package('framework')]
final class ConditionDate implements ConditionOperator
{
    public const BEFORE = 'before';
    public const ON = 'on';
    public const AFTER = 'after';
    public const OPERATORS = [self::BEFORE, self::ON, self::AFTER];

    public function operands(): array
    {
        return array_fill_keys(self::OPERATORS, ['type' => 'string', 'format' => 'date', 'minLength' => 10, 'maxLength' => 10]);
    }

    public function supports(object $rule, array $property): bool
    {
        $choices = ConditionChoice::values($property);
        $value = $rule->value ?? null;

        return ($property['type'] ?? null) === 'string' && ($property['format'] ?? null) === 'date'
            && !isset($rule->currencyField) && self::isValid($value)
            && ($choices === [] || (isset($property['x-shopwell-condition']) && \in_array($value, $choices, true)));
    }

    public function evaluate(object $rule, array $values, bool $unanswered): bool
    {
        return !$unanswered && self::matches($rule, $values[$rule->field] ?? null);
    }

    public static function isValid(mixed $value): bool
    {
        return \is_string($value) && \strlen($value) === 10 && DateTimeFormats::date($value);
    }

    /**
     * @param Comparison $rule
     */
    public static function matches(object $rule, mixed $actual): bool
    {
        if (!self::isValid($actual)) {
            throw ApprovalFlowException::invalidRequestForm('/' . $rule->field, 'Expected a calendar date.');
        }

        $threshold = $rule->value ?? null;

        // Full ISO dates sort chronologically without converting them to instants.
        return match ($rule->operator) {
            self::BEFORE => $actual < $threshold,
            self::ON => $actual === $threshold,
            self::AFTER => $actual > $threshold,
            default => throw ApprovalFlowException::invalidNodeExecutor(ConditionNodeExecutor::class, 'Unsupported date comparison: ' . $rule->operator),
        };
    }
}
