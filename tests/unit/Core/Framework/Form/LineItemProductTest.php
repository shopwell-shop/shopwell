<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\Form;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Form\LineItemProduct;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(LineItemProduct::class)]
class LineItemProductTest extends TestCase
{
    public function testMissingFactorLeavesTheResultUnanswered(): void
    {
        static::assertNull(LineItemProduct::calculate(0, null, ['type' => 'number', 'title' => 'Cost']));
    }

    public function testComputesExactDecimalProduct(): void
    {
        static::assertSame(0.02, LineItemProduct::calculate(0.1, 0.2, ['type' => 'number', 'title' => 'Cost']));
    }

    public function testIntegerProductRetainsItsType(): void
    {
        static::assertSame(3, LineItemProduct::calculate(1.5, 2, ['type' => 'integer', 'title' => 'Pieces']));
    }

    #[DataProvider('unrepresentableProducts')]
    public function testRejectsLossyResults(float $left, float $right, string $type): void
    {
        $this->expectException(FormException::class);
        LineItemProduct::calculate($left, $right, ['type' => $type, 'title' => 'Total']);
    }

    public static function unrepresentableProducts(): iterable
    {
        yield 'decimal precision' => [1.234567891234567, 1.234567891234567, 'number'];
        yield 'overflow' => [1e300, 1e300, 'number'];
        yield 'underflow' => [1e-250, 1e-250, 'number'];
        yield 'fractional integer result' => [0.5, 3.0, 'integer'];
        yield 'unsafe integer result' => [9007199254740991.0, 2.0, 'integer'];
    }
}
