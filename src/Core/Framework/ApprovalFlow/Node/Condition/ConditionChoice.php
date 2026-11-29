<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class ConditionChoice
{
    public const SELECTED = 'selected';
    public const NOT_SELECTED = 'notSelected';

    /**
     * @param array<string, mixed> $property
     *
     * @return list<string>
     */
    public static function values(array $property): array
    {
        $schema = ($property['type'] ?? null) === 'array' ? ($property['items'] ?? []) : $property;
        if (($schema['type'] ?? null) !== 'string' || !\is_array($schema['oneOf'] ?? null)) {
            return [];
        }

        $values = [];
        foreach ($schema['oneOf'] as $option) {
            if (!\is_string($option['const'] ?? null) || !\is_string($option['title'] ?? null)) {
                return [];
            }
            $values[] = $option['const'];
        }

        return $values;
    }

    public static function matches(string $operator, mixed $selection, string $value, string $field): bool
    {
        // An unanswered optional field must not satisfy a negative branch.
        if ($selection === null) {
            return false;
        }

        $selected = match (true) {
            \is_string($selection) => $selection === $value,
            \is_array($selection) && array_is_list($selection) => \in_array($value, $selection, true),
            default => throw ApprovalFlowException::invalidRequestForm('/' . $field, 'Expected a choice selection.'),
        };

        return $operator === self::SELECTED ? $selected : !$selected;
    }
}
