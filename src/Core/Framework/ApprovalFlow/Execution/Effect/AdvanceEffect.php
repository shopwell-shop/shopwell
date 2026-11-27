<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Effect;

use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\NodeEffectType;
use Shopwell\Core\Framework\Log\Package;

/**
 * Select published output ports; null requests the unambiguous single outgoing connection.
 */
#[Package('framework')]
final readonly class AdvanceEffect implements NodeEffect
{
    /**
     * @var list<string>|null
     */
    public ?array $outputPorts;

    /**
     * @var list<string>
     */
    public array $unmatchedPaths;

    /**
     * @param list<string>|null $outputPorts
     * @param string|null $configurationPath JSON Pointer relative to the node configuration that selected the route
     * @param list<string> $unmatchedPaths Configuration pointers to comparisons that ruled out alternatives
     */
    public function __construct(
        ?array $outputPorts = null,
        public ?string $configurationPath = null,
        array $unmatchedPaths = [],
    ) {
        $this->unmatchedPaths = array_map(static fn (string $path): string => $path, $unmatchedPaths);
        $this->outputPorts = $outputPorts === null ? null : array_map(static fn (string $port): string => $port, $outputPorts);
    }

    public function getType(): NodeEffectType
    {
        return NodeEffectType::Advance;
    }
}
