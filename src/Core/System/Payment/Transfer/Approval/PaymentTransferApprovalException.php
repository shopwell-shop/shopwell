<?php declare(strict_types=1);

namespace Shopwell\Core\System\Payment\Transfer\Approval;

use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\System\Payment\PaymentException;
use Symfony\Component\HttpFoundation\Response;

/**
 * @internal
 */
#[Package('framework')]
class PaymentTransferApprovalException extends PaymentException
{
    public const RESULT_CONFLICT = 'PAYMENT__TRANSFER_APPROVAL_RESULT_CONFLICT';

    public const INVALID_AMOUNT_BRANCH_CONFIGURATION = 'PAYMENT__INVALID_TRANSFER_AMOUNT_BRANCH_CONFIGURATION';

    public const INVALID_AMOUNT_BRANCH_EXECUTION = 'PAYMENT__INVALID_TRANSFER_AMOUNT_BRANCH_EXECUTION';

    public static function resultConflict(string $requestId, string $reason): self
    {
        return new self(Response::HTTP_CONFLICT, self::RESULT_CONFLICT, 'Approval result for request "{{ requestId }}" cannot be applied: {{ reason }}', ['requestId' => $requestId, 'reason' => $reason]);
    }

    public static function invalidAmountBranchConfiguration(string $path, string $reason, ?\Throwable $previous = null): self
    {
        return new self(
            Response::HTTP_UNPROCESSABLE_ENTITY,
            self::INVALID_AMOUNT_BRANCH_CONFIGURATION,
            'Invalid transfer amount branch: {{ reason }}',
            ['path' => $path, 'reason' => $reason],
            $previous,
        );
    }

    public static function invalidAmountBranchExecution(string $reason): self
    {
        return new self(
            Response::HTTP_INTERNAL_SERVER_ERROR,
            self::INVALID_AMOUNT_BRANCH_EXECUTION,
            'Cannot route the transfer approval by amount: {{ reason }}',
            ['reason' => $reason],
        );
    }

    public static function invalidIds(): self
    {
        return new self(Response::HTTP_BAD_REQUEST, 'PAYMENT__TRANSFER_APPROVAL_IDS_INVALID', 'Expected a list of at most 100 transfer UUIDs.');
    }

    public static function blocked(string $reason): self
    {
        return new self(Response::HTTP_CONFLICT, 'PAYMENT__TRANSFER_APPROVAL_REQUIRED', 'The transfer approval is not executable: {{ reason }}.', ['reason' => $reason]);
    }
}
