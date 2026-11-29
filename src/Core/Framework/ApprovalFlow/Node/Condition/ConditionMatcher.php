<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type Comparison from ConditionOperator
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

    public function __construct(NodeExecutionContext $context, private ConditionOperatorRegistry $operators)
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
        $unanswered = !\array_key_exists($rule->field, $this->fields) && isset($this->optionalFields[$rule->field]);

        return $this->operators->get($rule->operator)->evaluate($rule, $this->fields, $unanswered);
    }
}
