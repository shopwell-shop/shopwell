<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Brick\Math\BigDecimal;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class ConditionColumnSum implements ConditionOperator
{
    public const NAME = 'columnSum';

    public function operands(): array
    {
        return [self::NAME => [
            'type' => 'object',
            'additionalProperties' => false,
            'required' => ['column', 'comparison', 'threshold'],
            'properties' => [
                'column' => ['type' => 'string', 'minLength' => 1],
                'comparison' => ['enum' => ConditionNumber::OPERATORS],
                'threshold' => ['type' => 'number', 'minimum' => -9007199254740991, 'maximum' => 9007199254740991],
            ],
        ]];
    }

    public function supports(object $rule, array $property): bool
    {
        $column = ($rule->value ?? null) instanceof \stdClass ? ($rule->value->column ?? null) : null;
        $items = $property['items'] ?? [];

        return !isset($rule->currencyField) && ($property['type'] ?? null) === 'array' && ($items['type'] ?? null) === 'object'
            && \is_string($column) && \in_array($column, $items['x-shopwell-columns'] ?? [], true)
            && \in_array($items['properties'][$column]['type'] ?? null, ['number', 'integer'], true);
    }

    public function evaluate(object $rule, array $values, bool $unanswered): bool
    {
        if ($unanswered) {
            return false;
        }

        $operand = $rule->value ?? null;
        if (!$operand instanceof \stdClass) {
            throw ApprovalFlowException::invalidNodeExecutor(self::class, 'Expected a column sum comparison.');
        }
        $rows = $values[$rule->field] ?? null;
        if (!\is_array($rows) || !array_is_list($rows)) {
            throw ApprovalFlowException::invalidRequestForm('/' . $rule->field, 'Expected a list of rows.');
        }
        $sum = null;
        foreach ($rows as $index => $row) {
            if (!$row instanceof \stdClass) {
                throw ApprovalFlowException::invalidRequestForm("/{$rule->field}/{$index}", 'Expected a line item.');
            }
            if (!\property_exists($row, $operand->column)) {
                continue;
            }
            $amount = $row->{$operand->column};
            if (!\is_int($amount) && !\is_float($amount)) {
                throw ApprovalFlowException::invalidRequestForm("/{$rule->field}/{$index}/{$operand->column}", 'Expected a numeric column value.');
            }
            $decimal = self::decimal($amount);
            $sum = $sum === null ? $decimal : $sum->plus($decimal);
        }

        return $sum !== null && ConditionNumber::compare($sum->compareTo(self::decimal($operand->threshold)), $operand->comparison);
    }

    private static function decimal(int|float $value): BigDecimal
    {
        return \is_int($value) ? BigDecimal::of($value) : BigDecimal::fromFloatShortest($value);
    }
}
