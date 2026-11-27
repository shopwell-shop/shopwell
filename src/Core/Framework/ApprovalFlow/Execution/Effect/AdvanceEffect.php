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
     * @param list<string>|null $outputPorts
     * @param string|null $configurationPath JSON Pointer relative to the node configuration that selected the route
     */
    public function __construct(?array $outputPorts = null, public ?string $configurationPath = null)
    {
        $this->outputPorts = $outputPorts === null ? null : array_map(static fn (string $port): string => $port, $outputPorts);
    }

    public function getType(): NodeEffectType
    {
        return NodeEffectType::Advance;
    }
}
