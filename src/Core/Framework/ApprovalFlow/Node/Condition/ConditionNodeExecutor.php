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

        $form = json_decode($context->formJson, associative: true, flags: \JSON_THROW_ON_ERROR);
        foreach ($configuration->branches as $priority => $branch) {
            foreach ($branch->groups as $index => $group) {
                if ($this->matchesGroup($form, $group)) {
                    return new AdvanceEffect([$branch->id], '/branches/' . $priority . '/groups/' . $index);
                }
            }
        }

        return new AdvanceEffect([ConditionNodeConfiguration::FALLBACK], '/branches');
    }

    /**
     * @param array<string, mixed> $form
     * @param non-empty-list<Comparison> $group
     */
    private function matchesGroup(array $form, array $group): bool
    {
        foreach ($group as $rule) {
            $field = $rule->field;
            $actual = $form[$field] ?? null;
            $expected = \is_string($rule->value) ? $rule->value : (int) $rule->value;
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

            $matches = match ($rule->operator) {
                Rule::OPERATOR_EQ => $actual === $expected,
                Rule::OPERATOR_NEQ => $actual !== $expected,
                Rule::OPERATOR_LT => $actual < $expected,
                Rule::OPERATOR_LTE => $actual <= $expected,
                Rule::OPERATOR_GT => $actual > $expected,
                Rule::OPERATOR_GTE => $actual >= $expected,
            };
            if (!$matches) {
                return false;
            }
        }

        return true;
    }
}
