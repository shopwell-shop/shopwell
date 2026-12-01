<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures;

use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\UserAssigneeSource;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeReleaseDependencies;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ReleaseDependentNodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final readonly class FinanceNodeConfiguration implements ReleaseDependentNodeConfiguration
{
    public function __construct(public int $limit, public bool $enabled, public ?string $reviewReleaseId = null)
    {
    }

    public function collectDependencies(NodeReleaseDependencies $dependencies): void
    {
        $dependencies->addPolicy(ApprovalNodeConfiguration::ALL, '1.0.0');
        $dependencies->addAssigneeSource(UserAssigneeSource::IDENTITY);
        if ($this->reviewReleaseId !== null) {
            $dependencies->addSubflowRelease($this->reviewReleaseId);
        }
    }

    public function jsonSerialize(): array
    {
        $configuration = [
            'limit' => $this->limit,
            'enabled' => $this->enabled,
            'note' => null,
            'options' => new \stdClass(),
            'groups' => [],
        ];
        if ($this->reviewReleaseId !== null) {
            $configuration['reviewReleaseId'] = $this->reviewReleaseId;
        }

        return $configuration;
    }
}
