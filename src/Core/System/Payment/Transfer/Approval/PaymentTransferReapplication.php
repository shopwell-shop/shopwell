<?php declare(strict_types=1);

namespace Shopwell\Core\System\Payment\Transfer\Approval;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferEntity;
use Shopwell\Core\System\Payment\Transfer\PaymentTransferStates;

/**
 * @internal
 */
#[Package('framework')]
final class PaymentTransferReapplication
{
    public static function isAvailable(PaymentTransferEntity $transfer, ?ApprovalInstanceStatus $status, ?ApprovalOutcome $outcome): bool
    {
        return match ($transfer->statusMachineState?->getTechnicalName()) {
            PaymentTransferStates::STATE_CREATED => $transfer->submitAttempts === 0 && $outcome === ApprovalOutcome::Rejected,
            PaymentTransferStates::STATE_CANCELED => $transfer->submitAttempts === 0 && $status === ApprovalInstanceStatus::Withdrawn,
            PaymentTransferStates::STATE_FAILED => $transfer->submitAttempts > 0 && $outcome === ApprovalOutcome::Approved,
            default => false,
        };
    }
}
