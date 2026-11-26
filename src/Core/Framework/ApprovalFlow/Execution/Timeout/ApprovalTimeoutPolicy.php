<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout;

use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;

/**
 * Runs once for a task that is still pending at its deadline, inside the approval transaction.
 * Implementations may write transaction-local records. External delivery should use an outbox.
 */
#[Package('framework')]
interface ApprovalTimeoutPolicy
{
    public function onTimeout(OverdueApprovalTask $task, Context $context): void;
}
