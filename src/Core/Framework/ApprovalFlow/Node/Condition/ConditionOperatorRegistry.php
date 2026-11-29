<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class ConditionOperatorRegistry
{
    /**
     * @var array<string, ConditionOperator>
     */
    private array $operators = [];

    /**
     * @param iterable<ConditionOperator> $handlers
     */
    public function __construct(iterable $handlers)
    {
        foreach ($handlers as $handler) {
            foreach (array_keys($handler->operands()) as $name) {
                if (isset($this->operators[$name])) {
                    throw ApprovalFlowException::invalidNodeType($handler::class, 'Duplicate condition operator: ' . $name);
                }
                $this->operators[$name] = $handler;
            }
        }
    }

    public function get(string $name): ConditionOperator
    {
        return $this->operators[$name] ?? throw ApprovalFlowException::invalidNodeType(ConditionNodeConfiguration::TYPE, 'Unknown condition operator: ' . $name);
    }

    public function has(string $name): bool
    {
        return isset($this->operators[$name]);
    }
}
