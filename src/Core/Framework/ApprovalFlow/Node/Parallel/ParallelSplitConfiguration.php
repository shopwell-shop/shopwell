<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Parallel;

use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 *
 * @codeCoverageIgnore
 */
#[Package('framework')]
final readonly class ParallelSplitConfiguration implements NodeConfiguration
{
    public const TYPE = 'core:parallel-split';

    public const VERSION = '1.0.0';

    public const OUTPUT_PORTS = ['left', 'right'];

    public function __construct(public string $joinNodeId)
    {
    }

    /**
     * @return array{joinNodeId: string}
     */
    public function jsonSerialize(): array
    {
        return ['joinNodeId' => $this->joinNodeId];
    }
}
