<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution;

use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\MessageQueue\AsyncMessageInterface;

/**
 * Wakes progression for one instance using its current committed execution state.
 *
 * @internal
 *
 * @codeCoverageIgnore
 */
#[Package('framework')]
final readonly class ProgressApprovalInstanceMessage implements AsyncMessageInterface
{
    public function __construct(public string $instanceId)
    {
    }
}
