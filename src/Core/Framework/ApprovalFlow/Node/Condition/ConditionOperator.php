<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-type Comparison object{field: string, operator: string, value?: string|int|float|bool|list<string>|\stdClass, currencyField?: string, currency?: string}
 */
#[Package('framework')]
interface ConditionOperator
{
    /**
     * Maps each operator name to the JSON Schema of its operand, or false for a unary test.
     *
     * @return array<string, array<string, mixed>|false>
     */
    public function operands(): array;

    /**
     * @param Comparison $rule
     * @param array<string, mixed> $property Frozen form field declaration
     */
    public function supports(object $rule, array $property): bool;

    /**
     * @param Comparison $rule
     * @param array<string, mixed> $values Frozen submission
     * @param bool $unanswered The optional field was omitted from the submission
     */
    public function evaluate(object $rule, array $values, bool $unanswered): bool;
}
