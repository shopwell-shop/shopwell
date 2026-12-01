<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Plan;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionState;
use Shopwell\Core\Framework\Log\Package;

/**
 * Ordered changes to one execution, prepared against the same state the writer will check.
 *
 * @internal
 */
#[Package('framework')]
final readonly class ApprovalExecutionPlan
{
    /**
     * @param non-empty-list<ExecutionChange> $steps
     */
    private function __construct(
        public ApprovalExecutionState $execution,
        public array $steps,
    ) {
    }

    public static function completeAndActivate(ApprovalExecutionState $execution, ActivateRoutes $routes): self
    {
        $steps = [];
        if ($execution->waitingScopeId !== null) {
            $steps[] = new CloseScope($execution->waitingScopeId);
        }
        $steps[] = new CompleteExecution();
        $steps[] = $routes;

        return new self($execution, $steps);
    }

    public static function advanceApproval(ApprovalExecutionState $execution, ActivateRoutes $routes): self
    {
        return new self($execution, [new MarkExecutionAdvanced(), $routes]);
    }

    public static function requestApproval(ApprovalExecutionState $execution, CreateApprovalTasks $tasks): self
    {
        return new self($execution, [$tasks]);
    }

    public static function waitForArrival(ApprovalExecutionState $execution): self
    {
        return new self($execution, [new WaitForArrival()]);
    }

    public static function openScope(ApprovalExecutionState $execution, OpenScope $scope): self
    {
        return new self($execution, [$scope]);
    }

    public static function openSubflow(ApprovalExecutionState $execution, OpenSubflow $subflow): self
    {
        return new self($execution, [$subflow]);
    }

    public static function completeGraph(ApprovalExecutionState $execution, ApprovalOutcome $outcome): self
    {
        if ($execution->waitingScopeId !== null) {
            throw ApprovalFlowException::invalidExecutionScope($execution->nodeId, 'A child scope must return before the process can complete.');
        }

        $step = $execution->scopeId === null
            ? new CompleteInstance($outcome)
            : new ReturnFromSubflow($execution->scopeId, $outcome);

        return new self($execution, [$step]);
    }

    public static function reject(ApprovalExecutionState $execution): self
    {
        return new self($execution, [new RejectInstance()]);
    }

    public static function returnToApproval(ApprovalExecutionState $execution, ReturnToApproval $return): self
    {
        return new self($execution, [$return]);
    }
}
