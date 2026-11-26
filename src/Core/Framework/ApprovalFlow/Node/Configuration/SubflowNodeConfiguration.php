<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Configuration;

use Shopwell\Core\Framework\Log\Package;

/**
 * @codeCoverageIgnore
 */
#[Package('framework')]
final readonly class SubflowNodeConfiguration implements NodeConfiguration
{
    public function __construct(public string $releaseId)
    {
    }

    /**
     * @return array{releaseId: string}
     */
    public function jsonSerialize(): array
    {
        return ['releaseId' => $this->releaseId];
    }
}
