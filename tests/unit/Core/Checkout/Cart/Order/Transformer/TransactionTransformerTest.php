<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Checkout\Cart\Order\Transformer;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Checkout\Cart\Order\IdStruct;
use Shopwell\Core\Checkout\Cart\Order\OrderConverter;
use Shopwell\Core\Checkout\Cart\Order\Transformer\TransactionTransformer;
use Shopwell\Core\Checkout\Cart\Price\Struct\CalculatedPrice;
use Shopwell\Core\Checkout\Cart\Tax\Struct\CalculatedTaxCollection;
use Shopwell\Core\Checkout\Cart\Tax\Struct\TaxRuleCollection;
use Shopwell\Core\Checkout\Cart\Transaction\Struct\Transaction;
use Shopwell\Core\Checkout\Cart\Transaction\Struct\TransactionCollection;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Struct\ArrayStruct;
use Shopwell\Core\Test\Annotation\DisabledFeatures;

/**
 * @internal
 */
#[Package('checkout')]
#[CoversClass(TransactionTransformer::class)]
class TransactionTransformerTest extends TestCase
{
    public function testTransform(): void
    {
        $transaction = new Transaction(new CalculatedPrice(1, 1, new CalculatedTaxCollection(), new TaxRuleCollection()), 'test', Transaction::DEFAULT_IDENTIFIER);
        $transaction->setValidationStruct(new ArrayStruct());

        $data = TransactionTransformer::transform($transaction, 'state', Context::createDefaultContext());

        static::assertSame(Transaction::DEFAULT_IDENTIFIER, $data['identifier']);
        static::assertSame('test', $data['paymentMethodId']);
        static::assertSame($transaction->getAmount(), $data['amount']);
        static::assertSame('state', $data['stateId']);
        static::assertSame($transaction->getValidationStruct()?->jsonSerialize(), $data['validationData']);
    }

    public function testTransformLeavesStateAndValidationDataOfAnOrderTransaction(): void
    {
        $amount = new CalculatedPrice(1, 1, new CalculatedTaxCollection(), new TaxRuleCollection());
        $transaction = new Transaction($amount, 'test', Transaction::DEFAULT_IDENTIFIER);
        $transaction->setValidationStruct(new ArrayStruct());
        $transaction->addExtension(OrderConverter::ORIGINAL_ID, new IdStruct('order-transaction-id'));

        $data = TransactionTransformer::transform($transaction, 'state', Context::createDefaultContext());

        static::assertSame([
            'id' => 'order-transaction-id',
            'identifier' => Transaction::DEFAULT_IDENTIFIER,
            'paymentMethodId' => 'test',
            'amount' => $amount,
            'payload' => [],
        ], $data);
    }

    public function testTransformCarriesThePayloadForNewAndExistingTransactions(): void
    {
        $transaction = new Transaction(new CalculatedPrice(1, 1, new CalculatedTaxCollection(), new TaxRuleCollection()), 'test', Transaction::DEFAULT_IDENTIFIER);
        $transaction->setPayload(['psp' => 'reference-1']);

        $data = TransactionTransformer::transform($transaction, 'state', Context::createDefaultContext());
        static::assertSame(['psp' => 'reference-1'], $data['payload']);

        $transaction->addExtension(OrderConverter::ORIGINAL_ID, new IdStruct('order-transaction-id'));

        $data = TransactionTransformer::transform($transaction, 'state', Context::createDefaultContext());
        static::assertSame(['psp' => 'reference-1'], $data['payload']);
    }

    public function testTransformCollection(): void
    {
        $transaction = new Transaction(new CalculatedPrice(1, 1, new CalculatedTaxCollection(), new TaxRuleCollection()), 'test', Transaction::DEFAULT_IDENTIFIER);
        $transaction->setValidationStruct(new ArrayStruct());

        $data = TransactionTransformer::transformCollection(new TransactionCollection([$transaction]), 'state', Context::createDefaultContext());
        $data = $data[0];

        static::assertSame('test', $data['paymentMethodId']);
        static::assertSame($transaction->getAmount(), $data['amount']);
        static::assertSame('state', $data['stateId']);
        static::assertSame($transaction->getValidationStruct()?->jsonSerialize(), $data['validationData']);
    }

    #[DisabledFeatures(['v6.8.0.0'])]
    public function testTransformWritesNoIdentifierForATransactionWithoutOne(): void
    {
        $transaction = new Transaction(new CalculatedPrice(1, 1, new CalculatedTaxCollection(), new TaxRuleCollection()), 'test');

        $data = TransactionTransformer::transform($transaction, 'state', Context::createDefaultContext());

        static::assertNull($data['identifier']);
    }
}
