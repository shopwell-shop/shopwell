<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Rule\Rule;

/**
 * @phpstan-import-type Comparison from ConditionNodeConfiguration
 *
 * @internal
 */
#[Package('framework')]
final readonly class ConditionMatcher
{
    /**
     * @var array<string, mixed>
     */
    private array $fields;

    /**
     * @var array<array-key, mixed>
     */
    private array $optionalFields;

    public function __construct(NodeExecutionContext $context)
    {
        $this->fields = get_object_vars(json_decode($context->formJson, flags: \JSON_THROW_ON_ERROR));
        $schema = $context->formSchemaJson === null ? [] : json_decode($context->formSchemaJson, associative: true, flags: \JSON_THROW_ON_ERROR);
        $this->optionalFields = array_diff_key($schema['properties'] ?? [], array_flip($schema['required'] ?? []));
    }

    /**
     * @param non-empty-list<Comparison> $group
     */
    public function matchesAll(array $group): bool
    {
        foreach ($group as $rule) {
            if (!$this->matches($rule)) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param Comparison $rule
     */
    private function matches(object $rule): bool
    {
        $actual = $this->fields[$rule->field] ?? null;
        if ($rule->operator === ConditionChoice::SELECTED || $rule->operator === ConditionChoice::NOT_SELECTED) {
            return ConditionChoice::matches($rule->operator, $actual, (string) $rule->value, $rule->field);
        }

        if (\in_array($rule->operator, ConditionDate::OPERATORS, true)) {
            return !$this->isUnanswered($rule->field) && ConditionDate::matches($rule, $actual);
        }

        if (\is_int($rule->value) || \is_float($rule->value)) {
            return !$this->isUnanswered($rule->field) && ConditionNumber::matches($rule, $this->fields);
        }

        if (\is_bool($rule->value) && $this->isUnanswered($rule->field)) {
            return false;
        }
        if (\gettype($actual) !== \gettype($rule->value)) {
            throw ApprovalFlowException::invalidRequestForm('/' . $rule->field, 'Missing or invalid condition field.');
        }

        return $rule->operator === Rule::OPERATOR_EQ ? $actual === $rule->value : $actual !== $rule->value;
    }

    private function isUnanswered(string $field): bool
    {
        return !\array_key_exists($field, $this->fields) && isset($this->optionalFields[$field]);
    }
}
