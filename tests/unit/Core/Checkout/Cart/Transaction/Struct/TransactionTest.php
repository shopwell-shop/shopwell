<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Checkout\Cart\Transaction\Struct;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Checkout\Cart\Price\Struct\CalculatedPrice;
use Shopwell\Core\Checkout\Cart\Tax\Struct\CalculatedTaxCollection;
use Shopwell\Core\Checkout\Cart\Tax\Struct\TaxRuleCollection;
use Shopwell\Core\Checkout\Cart\Transaction\Struct\Transaction;
use Shopwell\Core\Framework\Feature\FeatureException;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Test\Annotation\DisabledFeatures;
use Shopwell\Core\Test\Assert\Serialization;

/**
 * @internal
 */
#[Package('checkout')]
#[CoversClass(Transaction::class)]
class TransactionTest extends TestCase
{
    public function testIdentifierNamesTheTransactionInTheApi(): void
    {
        $transaction = $this->createTransaction('gift-card');

        static::assertSame('gift-card', $transaction->getIdentifier());
        static::assertSame('gift-card', $transaction->jsonSerialize()['identifier']);
    }

    /**
     * @deprecated tag:v6.8.0 - Remove together with the null default of the identifier
     */
    public function testConstructingWithoutIdentifierThrowsWithTheMajorFlag(): void
    {
        $this->expectExceptionObject(FeatureException::error(
            'Tried to access deprecated functionality: Not passing $identifier to ' . Transaction::class . ' is deprecated, it will be required in v6.8.0.0.'
        ));

        $this->createTransaction(null);
    }

    #[DisabledFeatures(['v6.8.0.0'])]
    public function testTransactionWithoutIdentifierHasNone(): void
    {
        static::assertNull($this->createTransaction(null)->getIdentifier());
    }

    public function testTransactionOfACartPersistedBeforeIdentifiersExistedHasNone(): void
    {
        $transaction = Serialization::assertUnserializedInstanceOf(Transaction::class, \sprintf('O:%d:"%s":0:{}', \strlen(Transaction::class), Transaction::class));

        static::assertNull($transaction->getIdentifier());
    }

    public function testProtectedPayloadValuesStayOutOfTheSerializedStruct(): void
    {
        $transaction = $this->createTransaction(Transaction::DEFAULT_IDENTIFIER);
        $transaction->setPayload(['installments' => 3, 'psp' => 'ref-1'], ['psp' => true]);

        static::assertSame(['installments' => 3], $transaction->jsonSerialize()['payload']);
    }

    private function createTransaction(?string $identifier): Transaction
    {
        return new Transaction(
            new CalculatedPrice(0, 0, new CalculatedTaxCollection(), new TaxRuleCollection()),
            'payment-method-id',
            $identifier
        );
    }
}
