<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Copy;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\AdvanceEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\NodeExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class CopyExecutor implements NodeExecutor
{
    public function getType(): string
    {
        return CopyNodeConfiguration::TYPE;
    }

    public function getVersion(): string
    {
        return CopyNodeConfiguration::VERSION;
    }

    public function enter(NodeConfiguration $configuration, NodeExecutionContext $context = new NodeExecutionContext()): AdvanceEffect
    {
        if (!$configuration instanceof CopyNodeConfiguration) {
            throw ApprovalFlowException::invalidNodeExecutor(self::class, 'Expected CopyNodeConfiguration.');
        }

        return new AdvanceEffect();
    }
}
