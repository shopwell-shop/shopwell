<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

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
class ConditionNodeExecutor implements NodeExecutor
{
    public function __construct(private readonly ConditionOperatorRegistry $operators)
    {
    }

    public function getType(): string
    {
        return ConditionNodeConfiguration::TYPE;
    }

    public function getVersion(): string
    {
        return ConditionNodeConfiguration::VERSION;
    }

    public function enter(NodeConfiguration $configuration, NodeExecutionContext $context = new NodeExecutionContext()): AdvanceEffect
    {
        if (!$configuration instanceof ConditionNodeConfiguration) {
            throw ApprovalFlowException::invalidNodeExecutor(self::class, 'Expected ConditionNodeConfiguration.');
        }

        $matcher = new ConditionMatcher($context, $this->operators);
        foreach ($configuration->branches as $branch) {
            foreach ($branch->groups as $group) {
                if ($matcher->matchesAll($group)) {
                    return new AdvanceEffect([$branch->id]);
                }
            }
        }

        return new AdvanceEffect([ConditionNodeConfiguration::FALLBACK]);
    }
}
