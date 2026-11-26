<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout;

use Shopwell\Core\Framework\Log\Package;

/**
 * @codeCoverageIgnore
 */
#[Package('framework')]
final readonly class OverdueApprovalTask
{
    public function __construct(
        public string $id,
        public string $instanceId,
        public string $executionId,
        public string $assigneeId,
    ) {
    }
}
