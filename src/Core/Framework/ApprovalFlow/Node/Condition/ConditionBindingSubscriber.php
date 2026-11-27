<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingValidationEvent;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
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
                $property = $schema['properties'][$rule->field] ?? [];
                $declaration = $property['x-shopwell-condition'] ?? [];
                $currencyField = $rule->currencyField ?? null;
                $type = \is_string($rule->value) ? 'string' : 'integer';
                if (($property['type'] ?? null) === $type
                    && \in_array($rule->operator, $declaration['operators'] ?? [], true)
                    && $currencyField === ($declaration['currencyField'] ?? null)
                    && ($currencyField === null || ($schema['properties'][$currencyField]['type'] ?? null) === 'string')
                ) {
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
}
