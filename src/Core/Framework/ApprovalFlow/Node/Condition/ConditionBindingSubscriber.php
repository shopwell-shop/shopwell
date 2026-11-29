<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingValidationEvent;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Rule\Rule;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * @phpstan-import-type Comparison from ConditionNodeConfiguration
 * @phpstan-import-type Branch from ConditionNodeConfiguration
 *
 * @internal
 */
#[Package('framework')]
class ConditionBindingSubscriber implements EventSubscriberInterface
{
    public static function getSubscribedEvents(): array
    {
        return [ApprovalBindingValidationEvent::class => 'validate'];
    }

    public function validate(ApprovalBindingValidationEvent $event): void
    {
        /** @var object{nodes: list<object{type: string, config: object{branches: non-empty-list<Branch>}}>} $graph */
        $graph = json_decode($event->graphJson, flags: \JSON_THROW_ON_ERROR);
        $schema = json_decode($event->businessType->formSchema, associative: true, flags: \JSON_THROW_ON_ERROR);

        foreach ($graph->nodes as $index => $node) {
            if ($node->type !== ConditionNodeConfiguration::TYPE) {
                continue;
            }
            $configuration = new ConditionNodeConfiguration($node->config->branches);
            foreach ($configuration->comparisons() as $path => $rule) {
                if ($this->supports($rule, $schema['properties'] ?? [])) {
                    continue;
                }

                throw ApprovalFlowException::invalidNodeConfiguration(
                    ConditionNodeConfiguration::TYPE,
                    ConditionNodeConfiguration::VERSION,
                    "/nodes/{$index}/config" . $path,
                    \sprintf('Unsupported condition for field "%s" in %s@%s.', $rule->field, $event->businessType->type, $event->businessType->version),
                );
            }
        }
    }

    /**
     * @param Comparison $rule
     * @param array<string, mixed> $properties
     */
    private function supports(object $rule, array $properties): bool
    {
        $property = $properties[$rule->field] ?? null;
        if (!\is_array($property)) {
            return false;
        }
        $declaration = $property['x-shopwell-condition'] ?? null;
        $currencyField = $rule->currencyField ?? null;
        if ($currencyField !== ($declaration['currencyField'] ?? null)
            || ($currencyField !== null && ($properties[$currencyField]['type'] ?? null) !== 'string')
            || ($declaration !== null && !\in_array($rule->operator, $declaration['operators'] ?? [], true))) {
            return false;
        }

        $choices = ConditionChoice::values($property);
        if ($choices !== [] && !\in_array($rule->value, $choices, true)) {
            return false;
        }

        $type = $property['type'] ?? null;
        if (\in_array($rule->operator, [ConditionChoice::SELECTED, ConditionChoice::NOT_SELECTED], true)) {
            return $choices !== [] && $currencyField === null;
        }
        if (\in_array($rule->operator, ConditionDate::OPERATORS, true)) {
            return $type === 'string' && ($property['format'] ?? null) === 'date' && $currencyField === null
                && ($choices === [] || $declaration !== null) && ConditionDate::isValid($rule->value);
        }
        if ($type === 'boolean') {
            return $rule->operator === Rule::OPERATOR_EQ && \is_bool($rule->value) && $currencyField === null;
        }
        if ($type === 'string') {
            return $declaration !== null && \is_string($rule->value) && $currencyField === null;
        }

        return \in_array($rule->operator, ConditionNumber::OPERATORS, true) && match ($type) {
            'integer' => \is_int($rule->value) || (\is_float($rule->value) && floor($rule->value) === $rule->value),
            'number' => $currencyField === null && (\is_int($rule->value) || \is_float($rule->value)),
            default => false,
        };
    }
}
