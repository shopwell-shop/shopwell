<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Configuration;

use Shopwell\Core\Framework\Log\Package;

#[Package('framework')]
final class NodeReleaseDependencies
{
    /**
     * @var array<string, array{type: string, version: string}>
     */
    private array $policies = [];

    /**
     * @var array<string, string>
     */
    private array $assigneeSources = [];

    /**
     * @var array<string, string>
     */
    private array $subflowReleases = [];

    /**
     * @var array<string, string>
     */
    private array $timeoutPolicies = [];

    public function addPolicy(string $type, string $version): void
    {
        $this->policies[$type . '@' . $version] = ['type' => $type, 'version' => $version];
    }

    public function addAssigneeSource(string $identity): void
    {
        $this->assigneeSources[$identity] = $identity;
    }

    public function addSubflowRelease(string $releaseId): void
    {
        $this->subflowReleases[$releaseId] = $releaseId;
    }

    public function addTimeoutPolicy(string $type): void
    {
        $this->timeoutPolicies[$type] = $type;
    }

    /**
     * @return list<array{type: string, version: string}>
     */
    public function getPolicies(): array
    {
        return array_values($this->policies);
    }

    /**
     * @return list<string>
     */
    public function getAssigneeSourceIds(): array
    {
        return array_values($this->assigneeSources);
    }

    /**
     * @return list<string>
     */
    public function getSubflowReleaseIds(): array
    {
        return array_values($this->subflowReleases);
    }

    /**
     * @return list<string>
     */
    public function getTimeoutPolicyTypes(): array
    {
        return array_values($this->timeoutPolicies);
    }
}
