<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Parallel;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Branch\ApprovalExecutionBranchStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\AdvanceEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\NodeEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\WaitEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\NodeExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class ParallelJoinExecutor implements NodeExecutor
{
    public function getType(): string
    {
        return ParallelJoinConfiguration::TYPE;
    }

    public function getVersion(): string
    {
        return ParallelJoinConfiguration::VERSION;
    }

    public function enter(NodeConfiguration $configuration, NodeExecutionContext $context = new NodeExecutionContext()): NodeEffect
    {
        if ($context->scope === null) {
            throw ApprovalFlowException::invalidNodeExecutor(self::class, 'A parallel join requires its runtime scope.');
        }
        foreach ($context->scope->branches as $status) {
            if ($status !== ApprovalExecutionBranchStatus::Arrived) {
                return new WaitEffect();
            }
        }

        return new AdvanceEffect();
    }
}
