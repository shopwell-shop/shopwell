<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Parallel;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\OpenScopeEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\NodeExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class ParallelSplitExecutor implements NodeExecutor
{
    public function getType(): string
    {
        return ParallelSplitConfiguration::TYPE;
    }

    public function getVersion(): string
    {
        return ParallelSplitConfiguration::VERSION;
    }

    public function enter(NodeConfiguration $configuration, NodeExecutionContext $context = new NodeExecutionContext()): OpenScopeEffect
    {
        if (!$configuration instanceof ParallelSplitConfiguration) {
            throw ApprovalFlowException::invalidNodeExecutor(self::class, 'Expected ParallelSplitConfiguration.');
        }

        return new OpenScopeEffect(ParallelSplitConfiguration::OUTPUT_PORTS, $configuration->joinNodeId);
    }
}
