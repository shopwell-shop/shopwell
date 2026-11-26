<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee;

use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class InitiatorAssigneeSource implements ApprovalAssigneeSource
{
    public function getConfigurationSchema(): string
    {
        return '{"type":"object","maxProperties":0}';
    }

    public function resolve(\stdClass $options, NodeExecutionContext $context): array
    {
        return $context->initiatorId === null ? [] : [$context->initiatorId];
    }
}
