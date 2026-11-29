<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class ConditionChoiceSet implements ConditionOperator
{
    public const CONTAINS_ANY = 'containsAny';
    public const CONTAINS_ALL = 'containsAll';

    public function operands(): array
    {
        $choices = ['type' => 'array', 'minItems' => 1, 'uniqueItems' => true, 'items' => ['type' => 'string', 'minLength' => 1]];

        return [self::CONTAINS_ANY => $choices, self::CONTAINS_ALL => $choices];
    }

    public function supports(object $rule, array $property): bool
    {
        $choices = $rule->value ?? null;

        return ($property['type'] ?? null) === 'array' && !isset($rule->currencyField)
            && \is_array($choices) && $choices !== [] && array_diff($choices, ConditionChoice::values($property)) === [];
    }

    public function evaluate(object $rule, array $values, bool $unanswered): bool
    {
        $selection = $values[$rule->field] ?? null;
        if ($unanswered || $selection === []) {
            return false;
        }
        if (!\is_array($selection) || !array_is_list($selection)) {
            throw ApprovalFlowException::invalidRequestForm('/' . $rule->field, 'Expected a multiple choice selection.');
        }

        $choices = $rule->value ?? null;
        if (!\is_array($choices) || $choices === []) {
            throw ApprovalFlowException::invalidNodeExecutor(self::class, 'Expected a nonempty list of choices.');
        }

        $selected = static fn (string $choice): bool => \in_array($choice, $selection, true);

        return $rule->operator === self::CONTAINS_ANY ? array_any($choices, $selected) : array_all($choices, $selected);
    }
}
