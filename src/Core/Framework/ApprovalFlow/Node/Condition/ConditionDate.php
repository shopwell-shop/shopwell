<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Opis\JsonSchema\Formats\DateTimeFormats;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type Comparison from ConditionNodeConfiguration
 *
 * @internal
 */
#[Package('framework')]
final class ConditionDate
{
    public const BEFORE = 'before';
    public const ON = 'on';
    public const AFTER = 'after';
    public const OPERATORS = [self::BEFORE, self::ON, self::AFTER];

    public static function isValid(mixed $value): bool
    {
        return \is_string($value) && \strlen($value) === 10 && DateTimeFormats::date($value);
    }

    /**
     * @param Comparison $rule
     */
    public static function matches(object $rule, mixed $actual): bool
    {
        if (!self::isValid($actual)) {
            throw ApprovalFlowException::invalidRequestForm('/' . $rule->field, 'Expected a calendar date.');
        }

        // Full ISO dates sort chronologically without converting them to instants.
        return match ($rule->operator) {
            self::BEFORE => $actual < $rule->value,
            self::ON => $actual === $rule->value,
            self::AFTER => $actual > $rule->value,
            default => throw ApprovalFlowException::invalidNodeExecutor(ConditionNodeExecutor::class, 'Unsupported date comparison: ' . $rule->operator),
        };
    }
}
