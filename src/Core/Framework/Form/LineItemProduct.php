<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Brick\Math\BigDecimal;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class LineItemProduct
{
    /**
     * @param array<string, mixed> $column
     */
    public static function calculate(mixed $left, mixed $right, array $column): int|float|null
    {
        // Leave missing or mistyped source cells to the published schema's normal validation.
        if ((!\is_int($left) && !\is_float($left)) || (!\is_int($right) && !\is_float($right))) {
            return null;
        }

        if (!is_finite($left) || !is_finite($right)) {
            throw FormException::invalidColumnProduct($column['title']);
        }
        $product = self::decimal($left)->multipliedBy(self::decimal($right));
        $number = $product->toFloat();

        // The stored JSON number must agree with the decimal amount used for totals and routing.
        if (!is_finite($number) || !$product->isEqualTo(BigDecimal::fromFloatShortest($number))) {
            throw FormException::invalidColumnProduct($column['title']);
        }
        if ($column['type'] === 'integer') {
            if (floor($number) !== $number || abs($number) > 9007199254740991) {
                throw FormException::invalidColumnProduct($column['title']);
            }

            return $product->toInt();
        }

        return $number;
    }

    private static function decimal(int|float $value): BigDecimal
    {
        return \is_int($value) ? BigDecimal::of($value) : BigDecimal::fromFloatShortest($value);
    }
}
