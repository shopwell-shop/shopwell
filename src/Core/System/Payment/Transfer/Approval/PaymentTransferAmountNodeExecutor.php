<?php declare(strict_types=1);

namespace Shopwell\Core\System\Payment\Transfer\Approval;

use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\AdvanceEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\NodeExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class PaymentTransferAmountNodeExecutor implements NodeExecutor
{
    public function getType(): string
    {
        return PaymentTransferAmountNodeConfiguration::TYPE;
    }

    public function getVersion(): string
    {
        return PaymentTransferAmountNodeConfiguration::VERSION;
    }

    public function enter(NodeConfiguration $configuration, NodeExecutionContext $context = new NodeExecutionContext()): AdvanceEffect
    {
        if (!$configuration instanceof PaymentTransferAmountNodeConfiguration) {
            throw PaymentTransferApprovalException::invalidAmountBranchExecution('Expected PaymentTransferAmountNodeConfiguration.');
        }

        $form = json_decode($context->formJson, associative: true, flags: \JSON_THROW_ON_ERROR);
        if (!\is_int($form['amount'] ?? null) || !\is_string($form['currency'] ?? null)) {
            throw PaymentTransferApprovalException::invalidAmountBranchExecution('Expected a frozen transfer amount and currency.');
        }

        $belowThreshold = $form['currency'] === $configuration->currency && $form['amount'] < $configuration->threshold;

        return new AdvanceEffect([
            $belowThreshold ? PaymentTransferAmountNodeConfiguration::BELOW : PaymentTransferAmountNodeConfiguration::AT_OR_ABOVE,
        ]);
    }
}
