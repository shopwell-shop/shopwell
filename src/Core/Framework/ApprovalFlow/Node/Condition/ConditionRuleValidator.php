<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphDiagnostics;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphTopologyValidator;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphViolation;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\ViolationCategory;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphSchemaValidator;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type GraphPayload from GraphDiagnostics
 *
 * @phpstan-type DraftOperand object{operator?: string, value?: string|int|float|bool|list<string>|\stdClass, currencyField?: string}
 *
 * @internal
 */
#[Package('framework')]
final readonly class ConditionRuleValidator implements GraphTopologyValidator
{
    public function __construct(private ConditionOperatorRegistry $operators, private GraphSchemaValidator $schemas)
    {
    }

    public function validate(\stdClass $graph): iterable
    {
        foreach ($graph->nodes as $index => $node) {
            if ($node->type !== ConditionNodeConfiguration::TYPE || $node->typeVersion !== ConditionNodeConfiguration::VERSION) {
                continue;
            }
            /** @var object{branches: list<object{groups: list<list<DraftOperand>>}>}&\stdClass $configuration */
            $configuration = $node->config;
            foreach (ConditionNodeConfiguration::comparisons($configuration->branches) as $path => $rule) {
                yield from $this->violations($rule, "/nodes/$index/config" . $path);
            }
        }
    }

    /**
     * @param DraftOperand $rule
     *
     * @return list<GraphViolation>
     */
    public function violations(object $rule, string $path): array
    {
        // The publication schema requires an operator; the editor can save an unfinished row.
        if (!isset($rule->operator)) {
            return [];
        }
        if (!$this->operators->has($rule->operator)) {
            return [new GraphViolation(ViolationCategory::Capability, 'unknown_condition_operator', $path . '/operator', 'Unknown condition operator: ' . $rule->operator)];
        }

        $operand = $this->operators->get($rule->operator)->operands()[$rule->operator];
        if ($operand === false) {
            if (!isset($rule->value) && !isset($rule->currencyField)) {
                return [];
            }

            return [new GraphViolation(ViolationCategory::Draft, 'unexpected_condition_value', $path, 'This operator takes no comparison value or currency.')];
        }
        if (!isset($rule->value)) {
            return [new GraphViolation(ViolationCategory::Draft, 'missing_condition_value', $path . '/value', 'Select a comparison value.')];
        }

        return $this->schemas->validate($rule->value, json_encode($operand, \JSON_THROW_ON_ERROR), $path . '/value', ViolationCategory::Draft);
    }
}
