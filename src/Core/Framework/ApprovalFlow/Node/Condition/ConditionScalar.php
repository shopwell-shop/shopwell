<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Rule\Rule;

/**
 * @internal
 */
#[Package('framework')]
final class ConditionScalar implements ConditionOperator
{
    public function operands(): array
    {
        $number = ['type' => 'number'];
        $string = ['type' => 'string', 'minLength' => 1];
        $schemas = array_fill_keys(ConditionNumber::OPERATORS, $number);
        $schemas[Rule::OPERATOR_EQ] = ['oneOf' => [$number, $string, ['type' => 'boolean']]];
        $schemas[Rule::OPERATOR_NEQ] = ['oneOf' => [$number, $string]];

        return $schemas;
    }

    public function supports(object $rule, array $property): bool
    {
        $value = $rule->value ?? null;
        $type = $property['type'] ?? null;
        if ($type === 'string') {
            $choices = ConditionChoice::values($property);

            return isset($property['x-shopwell-condition']) && !isset($rule->currencyField) && \is_string($value)
                && \in_array($rule->operator, [Rule::OPERATOR_EQ, Rule::OPERATOR_NEQ], true)
                && ($choices === [] || \in_array($value, $choices, true));
        }

        return match ($type) {
            'boolean' => $rule->operator === Rule::OPERATOR_EQ && \is_bool($value) && !isset($rule->currencyField),
            'integer' => \is_int($value) || (\is_float($value) && floor($value) === $value),
            'number' => !isset($rule->currencyField) && (\is_int($value) || \is_float($value)),
            default => false,
        };
    }

    public function evaluate(object $rule, array $values, bool $unanswered): bool
    {
        $value = $rule->value ?? null;
        if (\is_int($value) || \is_float($value)) {
            return !$unanswered && ConditionNumber::matches($rule, $values);
        }
        if ($unanswered && \is_bool($value)) {
            return false;
        }

        $actual = $values[$rule->field] ?? null;
        if ($value === null || \gettype($actual) !== \gettype($value)) {
            throw ApprovalFlowException::invalidRequestForm('/' . $rule->field, 'Missing or invalid condition field.');
        }

        return $rule->operator === Rule::OPERATOR_EQ ? $actual === $value : $actual !== $value;
    }
}
