<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Request;

use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final readonly class ApprovalReminderReceipt
{
    public function __construct(
        public ApprovalReminderResult $status,
        public ?\DateTimeImmutable $nextReminderAt = null,
    ) {
    }
}
