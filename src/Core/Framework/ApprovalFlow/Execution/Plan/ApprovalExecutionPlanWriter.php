<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Plan;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ApprovalExecutionCommandContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeStore;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalSerialProgressionTest
 */
#[Package('framework')]
class ApprovalExecutionPlanWriter
{
    /**
     * @param array<class-string<ExecutionChange>, \Closure> $handlers
     */
    public function __construct(
        private readonly ApprovalExecutionStore $executions,
        private readonly ApprovalExecutionScopeStore $scopes,
        private readonly array $handlers,
    ) {
    }

    public function apply(ApprovalExecutionCommandContext $command, ApprovalExecutionPlan $plan): ?ApprovalOutcome
    {
        $execution = $this->executions->execution($command->instanceId, $plan->execution->id);
        if (get_object_vars($execution) !== get_object_vars($plan->execution)) {
            throw ApprovalFlowException::invalidNodeProgression($execution->id, 'The execution changed after its plan was prepared.');
        }
        $this->scopes->requireActive($command->instanceId, $execution);

        foreach ($plan->steps as $step) {
            $outcome = ($this->handlers[$step::class])($command, $execution, $step);
            if ($outcome !== null) {
                return $outcome;
            }
        }

        return null;
    }
}
