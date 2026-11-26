<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee;

use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\Log\Package;

/**
 * Registered as approval_flow.assignee_source, indexed by its exact type@version.
 */
#[Package('framework')]
interface ApprovalAssigneeSource
{
    public function getConfigurationSchema(): string;

    /**
     * Resolve candidates at node entry from the published options and the request snapshot.
     *
     * @return list<string>
     */
    public function resolve(\stdClass $options, NodeExecutionContext $context): array;
}
