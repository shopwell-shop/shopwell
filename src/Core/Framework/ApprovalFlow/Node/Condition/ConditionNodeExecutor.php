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
                if ($this->matchesGroup($fields, $group, $context)) {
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
    private function matchesGroup(array $form, array $group, NodeExecutionContext $context): bool
    {
        foreach ($group as $rule) {
            if (!$this->matches($rule, $form, $context)) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param Comparison $rule
     * @param array<string, mixed> $form
     */
    private function matches(object $rule, array $form, NodeExecutionContext $context): bool
    {
        $field = $rule->field;
        $actual = $form[$field] ?? null;
        $expected = $rule->value;
        if ($rule->operator === ConditionChoice::SELECTED || $rule->operator === ConditionChoice::NOT_SELECTED) {
            return ConditionChoice::matches($rule->operator, $actual, (string) $expected, $field);
        }
        if (\is_string($expected)) {
            if (!\is_string($actual)) {
                throw ApprovalFlowException::invalidRequestForm('/' . $field, 'Missing or invalid condition field.');
            }

            return $rule->operator === Rule::OPERATOR_EQ ? $actual === $expected : $actual !== $expected;
        }

        return ConditionNumber::matches($rule, $form, $context->formSchemaJson);
    }
}
