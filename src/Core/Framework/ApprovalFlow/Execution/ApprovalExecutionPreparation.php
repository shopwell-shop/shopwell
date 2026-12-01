<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ApprovalExecutionCommandContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\CallSubflowEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\NodeEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\OpenScopeEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\RequestApprovalEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Event\ApprovalReturnTargetsEvent;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ApprovalExecutionPlan;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CreateApprovalTasks;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\OpenSubflow;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ReturnToApproval;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\ApprovalPolicyRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\AssigneeLimitedApprovalPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\BatchedApprovalPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalAssigneeResolver;
use Shopwell\Core\Framework\Log\Package;

/**
 * Prepares current facts and verified entry output before invoking the pure planner.
 *
 * @internal
 *
 * @phpstan-import-type Target from ApprovalReturnTargetsEvent
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalSerialProgressionTest
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalParallelExecutionTest
 */
#[Package('framework')]
class ApprovalExecutionPreparation
{
    public function __construct(
        private readonly ApprovalExecutionScopeStore $scopes,
        private readonly ApprovalNodeContextLoader $contextLoader,
        private readonly ApprovalNodeEntry $nodes,
        private readonly ApprovalTransitionPlanner $planner,
        private readonly ApprovalAssigneeResolver $assignees,
        private readonly ApprovalPolicyRegistry $policies,
        private readonly ApprovalReleaseLoader $releases,
    ) {
    }

    public function enter(ApprovalExecutionCommandContext $command, ExecutableApprovalRelease $release, ApprovalExecutionState $execution): ApprovalExecutionPlan
    {
        $this->scopes->requireActive($command->instanceId, $execution);
        $facts = $this->contextLoader->load($command->instanceId, $execution);
        $effect = $this->nodes->enter($release, $execution->nodeId, $facts);

        return $this->fromEffect($command, $release, $execution, $effect, $facts);
    }

    /**
     * @param Target $target
     */
    public function returnToApproval(ApprovalExecutionCommandContext $command, ExecutableApprovalRelease $release, ApprovalExecutionState $source, string $taskId, array $target): ApprovalExecutionPlan
    {
        $facts = $this->contextLoader->load($command->instanceId, $source);
        $effect = $this->nodes->enter($release, $target['nodeId'], $facts);
        if (!$effect instanceof RequestApprovalEffect) {
            throw ApprovalFlowException::invalidNodeProgression($source->id, 'The return target must open an approval group.');
        }

        $return = new ReturnToApproval($taskId, $target['executionId'], $target['nodeId'], $this->approvalTasks($effect, $facts));

        return ApprovalExecutionPlan::returnToApproval($source, $return);
    }

    /**
     * The caller has already admitted this execution and evaluated the exact node entry.
     */
    public function fromEffect(ApprovalExecutionCommandContext $command, ExecutableApprovalRelease $release, ApprovalExecutionState $execution, NodeEffect $effect, NodeExecutionContext $facts = new NodeExecutionContext()): ApprovalExecutionPlan
    {
        $intent = match (true) {
            $effect instanceof RequestApprovalEffect => $this->approvalTasks($effect, $facts),
            $effect instanceof CallSubflowEffect => $this->openSubflow($effect),
            default => $effect,
        };
        $boundaries = $effect instanceof OpenScopeEffect
            ? $this->scopes->enclosingScopeBoundaries($command->instanceId, $execution->scopeId)
            : [];

        return $this->planner->enter($release->graph, $execution, $intent, $boundaries);
    }

    private function openSubflow(CallSubflowEffect $effect): OpenSubflow
    {
        $release = $this->releases->loadExecutable($effect->releaseId);

        return new OpenSubflow($release->graph->releaseId, $release->graph->startNodeId);
    }

    private function approvalTasks(RequestApprovalEffect $effect, NodeExecutionContext $facts): CreateApprovalTasks
    {
        $configuration = $effect->configuration;
        $policy = $this->policies->get($configuration->policy, $configuration->policyVersion);
        $limit = $policy instanceof AssigneeLimitedApprovalPolicy ? $policy->getMaxAssignees() : null;
        $assignees = $this->assignees->resolveAssignees($configuration, $facts, $limit);
        $batchSize = $policy instanceof BatchedApprovalPolicy ? $policy->getBatchSize() : null;

        return new CreateApprovalTasks($assignees, $configuration->policy, $configuration->policyVersion, $configuration->timeout, $batchSize);
    }
}
