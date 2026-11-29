<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Brick\Math\BigDecimal;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class LineItemTotal
{
    /**
     * @param iterable<int|float> $amounts Answered cells from one numeric column.
     */
    public static function sum(iterable $amounts): ?BigDecimal
    {
        $sum = null;
        foreach ($amounts as $amount) {
            $decimal = \is_int($amount) ? BigDecimal::of($amount) : BigDecimal::fromFloatShortest($amount);
            $sum = $sum === null ? $decimal : $sum->plus($decimal);
        }

        return $sum?->strippedOfTrailingZeros();
    }
}
