<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\System\Payment\Transfer\Approval;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferAmountNodeConfiguration;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferAmountNodeExecutor;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalException;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(PaymentTransferAmountNodeExecutor::class)]
class PaymentTransferAmountNodeExecutorTest extends TestCase
{
    public function testChoosesOnlyOneOutput(): void
    {
        $executor = new PaymentTransferAmountNodeExecutor();
        $configuration = new PaymentTransferAmountNodeConfiguration('CNY', 100005);
        $low = $executor->enter($configuration, new NodeExecutionContext('{"currency":"CNY","amount":100004}'));
        $high = $executor->enter($configuration, new NodeExecutionContext('{"currency":"CNY","amount":100005}'));

        static::assertSame(['below'], $low->outputPorts);
        static::assertSame(['atOrAbove'], $high->outputPorts);
    }

    public function testDoesNotRouteWithoutTheFrozenCurrency(): void
    {
        $executor = new PaymentTransferAmountNodeExecutor();
        $this->expectExceptionObject(PaymentTransferApprovalException::invalidAmountBranchExecution('Expected a frozen transfer amount and currency.'));

        $executor->enter(new PaymentTransferAmountNodeConfiguration('CNY', 100005), new NodeExecutionContext('{"amount":100005}'));
    }
}
