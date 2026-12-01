<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Publication;

use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Util\Hasher;

/**
 * Frozen derived configuration bytes bound to a graph plan, without release or execution authority.
 *
 * @internal
 */
#[Package('framework')]
final readonly class CompiledNodePlan
{
    public string $hash;

    /**
     * @param list<string> $subflowReleaseIds
     * @param list<string> $assigneeSourceIds
     * @param list<class-string> $serviceClasses
     * @param list<string> $timeoutPolicyTypes
     */
    public function __construct(
        public CompiledGraphPlan $graphPlan,
        public string $json,
        public array $subflowReleaseIds = [],
        public array $assigneeSourceIds = [],
        public array $serviceClasses = [],
        public array $timeoutPolicyTypes = [],
    ) {
        $this->hash = Hasher::hash($json, 'sha256');
    }
}
