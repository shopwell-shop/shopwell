<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Configuration;

use Shopwell\Core\Framework\Log\Package;

#[Package('framework')]
final readonly class SubflowNodeConfiguration implements ReleaseDependentNodeConfiguration
{
    public function __construct(public string $releaseId)
    {
    }

    public function collectDependencies(NodeReleaseDependencies $dependencies): void
    {
        $dependencies->addSubflowRelease($this->releaseId);
    }

    /**
     * @return array{releaseId: string}
     */
    public function jsonSerialize(): array
    {
        return ['releaseId' => $this->releaseId];
    }
}
