<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Rule\Rule;

/**
 * @phpstan-import-type Comparison from ConditionNodeConfiguration
 *
 * @internal
 */
#[Package('framework')]
final class ConditionNumber
{
    public const OPERATORS = [Rule::OPERATOR_EQ, Rule::OPERATOR_NEQ, Rule::OPERATOR_LT, Rule::OPERATOR_LTE, Rule::OPERATOR_GT, Rule::OPERATOR_GTE];

    /**
     * @param Comparison $rule
     * @param array<string, mixed> $form
     */
    public static function matches(object $rule, array $form, ?string $formSchemaJson): bool
    {
        $field = $rule->field;
        $actual = $form[$field] ?? null;
        if (!\array_key_exists($field, $form) && $formSchemaJson !== null) {
            $schema = json_decode($formSchemaJson, associative: true, flags: \JSON_THROW_ON_ERROR);
            if (isset($schema['properties'][$field]) && !\in_array($field, $schema['required'] ?? [], true)) {
                return false;
            }
        }
        if (!\is_int($actual) && !\is_float($actual)) {
            throw ApprovalFlowException::invalidRequestForm('/' . $field, 'Missing or invalid condition field.');
        }

        if (isset($rule->currencyField, $rule->currency)) {
            if (\is_float($actual) && floor($actual) !== $actual) {
                throw ApprovalFlowException::invalidRequestForm('/' . $field, 'Expected an integer amount in minor units.');
            }
            $currency = $form[$rule->currencyField] ?? null;
            if (!\is_string($currency)) {
                throw ApprovalFlowException::invalidRequestForm('/' . $rule->currencyField, 'Missing or invalid currency.');
            }
            if ($currency !== $rule->currency) {
                return false;
            }
        }

        $comparison = $actual <=> $rule->value;

        return match ($rule->operator) {
            Rule::OPERATOR_EQ => $comparison === 0,
            Rule::OPERATOR_NEQ => $comparison !== 0,
            Rule::OPERATOR_LT => $comparison < 0,
            Rule::OPERATOR_LTE => $comparison <= 0,
            Rule::OPERATOR_GT => $comparison > 0,
            Rule::OPERATOR_GTE => $comparison >= 0,
            default => throw ApprovalFlowException::invalidNodeExecutor(ConditionNodeExecutor::class, 'Unsupported numeric comparison: ' . $rule->operator),
        };
    }
}
