<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Plan;

use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalTimeout;
use Shopwell\Core\Framework\Log\Package;

/**
 * Resolved members and the frozen policy; persistence does not resolve people again.
 *
 * @internal
 */
#[Package('framework')]
final readonly class CreateApprovalTasks implements ExecutionChange
{
    /**
     * @var non-empty-list<string>
     */
    public array $initialAssigneeIds;

    /**
     * @var list<non-empty-list<string>>
     */
    public array $remainingAssigneeBatches;

    /**
     * @param non-empty-list<string> $assigneeIds
     * @param positive-int|null $batchSize
     */
    public function __construct(
        array $assigneeIds,
        public string $policy,
        public string $policyVersion,
        public ?ApprovalTimeout $timeout = null,
        ?int $batchSize = null,
    ) {
        $members = array_map(static fn (string $id): string => $id, $assigneeIds);
        $batches = $batchSize === null ? [$members] : array_chunk($members, $batchSize);
        $this->initialAssigneeIds = array_shift($batches);
        $this->remainingAssigneeBatches = $batches;
    }
}
