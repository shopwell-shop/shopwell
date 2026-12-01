<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ApprovalExecutionCommandContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Event\ApprovalNodeEnteredEvent;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ApprovalExecutionPlan;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ApprovalExecutionPlanWriter;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeStore;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Contracts\EventDispatcher\EventDispatcherInterface;

/**
 * Applies a prepared plan and drives ready executions to their next durable boundaries.
 * Commands choose admission and continuation; preparation, planning and storage own their phases.
 *
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalParallelExecutionTest
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalSerialProgressionTest
 */
#[Package('framework')]
class ApprovalFlowExecutor
{
    public function __construct(
        private readonly ApprovalExecutionStore $store,
        private readonly ApprovalExecutionScopeStore $scopes,
        private readonly ApprovalExecutionPlanWriter $writer,
        private readonly ApprovalExecutionPreparation $preparation,
        private readonly ApprovalReleaseLoader $releases,
        private readonly EventDispatcherInterface $events,
    ) {
    }

    public function execute(ApprovalExecutionCommandContext $command, ApprovalExecutionPlan $plan): ?ApprovalOutcome
    {
        return $this->writer->apply($command, $plan);
    }

    public function executeEntry(ApprovalExecutionCommandContext $command, ExecutableApprovalRelease $release, ApprovalExecutionPlan $plan): ?ApprovalOutcome
    {
        $outcome = $this->execute($command, $plan);
        $execution = $plan->execution;
        $node = $release->node($execution->nodeId);
        $this->events->dispatch(new ApprovalNodeEnteredEvent(
            $command->instanceId,
            $execution->id,
            $release->graph->releaseId,
            $execution->nodeId,
            $node['type'],
            $node['version'],
            $node['compiledJson'],
            $command->context,
        ));

        return $outcome;
    }

    public function run(ApprovalExecutionCommandContext $command, ExecutableApprovalRelease $release): ?ApprovalOutcome
    {
        $releases = [$release->graph->releaseId => $release];
        while (true) {
            $execution = $this->store->nextReady($command->instanceId);
            if ($execution === null) {
                return null;
            }
            $releaseId = $this->scopes->releaseId($command->instanceId, $execution->scopeId, $command->releaseId);
            $executable = $releases[$releaseId] ??= $this->releases->loadExecutable($releaseId);
            $plan = $this->preparation->enter($command, $executable, $execution);
            $outcome = $this->executeEntry($command, $executable, $plan);
            if ($outcome !== null) {
                return $outcome;
            }
        }
    }
}
