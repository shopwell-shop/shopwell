<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\AdvanceEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\NodeExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Rule\Rule;

/**
 * @phpstan-import-type Comparison from ConditionNodeConfiguration
 *
 * @internal
 */
#[Package('framework')]
class ConditionNodeExecutor implements NodeExecutor
{
    public function getType(): string
    {
        return ConditionNodeConfiguration::TYPE;
    }

    public function getVersion(): string
    {
        return ConditionNodeConfiguration::VERSION;
    }

    public function enter(NodeConfiguration $configuration, NodeExecutionContext $context = new NodeExecutionContext()): AdvanceEffect
    {
        if (!$configuration instanceof ConditionNodeConfiguration) {
            throw ApprovalFlowException::invalidNodeExecutor(self::class, 'Expected ConditionNodeConfiguration.');
        }

        $form = json_decode($context->formJson, flags: \JSON_THROW_ON_ERROR);
        $fields = get_object_vars($form);
        foreach ($configuration->branches as $branch) {
            foreach ($branch->groups as $group) {
                if ($this->matchesGroup($fields, $group)) {
                    return new AdvanceEffect([$branch->id]);
                }
            }
        }

        return new AdvanceEffect([ConditionNodeConfiguration::FALLBACK]);
    }

    /**
     * @param array<string, mixed> $form
     * @param non-empty-list<Comparison> $group
     */
    private function matchesGroup(array $form, array $group): bool
    {
        foreach ($group as $rule) {
            if (!$this->matches($rule, $form)) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param Comparison $rule
     * @param array<string, mixed> $form
     */
    private function matches(object $rule, array $form): bool
    {
        $field = $rule->field;
        $actual = $form[$field] ?? null;
        $expected = \is_string($rule->value) ? $rule->value : (int) $rule->value;
        if ($rule->operator === ConditionChoice::SELECTED || $rule->operator === ConditionChoice::NOT_SELECTED) {
            return ConditionChoice::matches($rule->operator, $actual, (string) $expected, $field);
        }
        if (\is_float($actual) && (float) (int) $actual === $actual) {
            $actual = (int) $actual;
        }
        if (\gettype($actual) !== \gettype($expected)) {
            throw ApprovalFlowException::invalidRequestForm('/' . $field, 'Missing or invalid condition field.');
        }

        if (isset($rule->currencyField, $rule->currency)) {
            $currency = $form[$rule->currencyField] ?? null;
            if (!\is_string($currency)) {
                throw ApprovalFlowException::invalidRequestForm('/' . $rule->currencyField, 'Missing or invalid currency.');
            }
            if ($currency !== $rule->currency) {
                return false;
            }
        }

        return match ($rule->operator) {
            Rule::OPERATOR_EQ => $actual === $expected,
            Rule::OPERATOR_NEQ => $actual !== $expected,
            Rule::OPERATOR_LT => $actual < $expected,
            Rule::OPERATOR_LTE => $actual <= $expected,
            Rule::OPERATOR_GT => $actual > $expected,
            Rule::OPERATOR_GTE => $actual >= $expected,
        };
    }
}
