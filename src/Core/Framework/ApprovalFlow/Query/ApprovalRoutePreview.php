<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Query;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphDiagnostics;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionGraph;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionState;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalNodeEntry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalTransitionPlanner;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Branch\ApprovalExecutionBranchStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\AdvanceEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\CallSubflowEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\RequestApprovalEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ActivateRoutes;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CompleteGraph;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\OpenScope;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\ApprovalPolicyRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalScopeSnapshot;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalAssigneeResolver;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskStatus;
use Shopwell\Core\Framework\ApprovalFlow\Graph\DraftGraph;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Publication\GraphPlanCompiler;
use Shopwell\Core\Framework\HttpException;
use Shopwell\Core\Framework\Log\Package;

/**
 * Projects the path through a draft assuming each reviewer votes to approve.
 *
 * @phpstan-import-type GraphPayload from GraphDiagnostics
 *
 * @phpstan-type Step array{nodeId: string, connectionIds?: list<string>, configurationPath?: string, unmatchedPaths?: list<string>, assigneeIds?: list<string>, policy?: string, outcome?: string, problem?: string, message?: string}
 *
 * @internal
 */
#[Package('framework')]
class ApprovalRoutePreview
{
    public function __construct(
        private readonly GraphPlanCompiler $graphs,
        private readonly ApprovalNodeEntry $nodes,
        private readonly ApprovalTransitionPlanner $planner,
        private readonly ApprovalAssigneeResolver $assignees,
        private readonly ApprovalPolicyRegistry $policies,
    ) {
    }

    /**
     * @return list<Step>
     */
    public function preview(DraftGraph $draft, NodeExecutionContext $sample): array
    {
        $compiled = $this->graphs->compile($draft);
        /** @var GraphPayload $document */
        $document = json_decode($compiled->snapshot->graphJson, flags: \JSON_THROW_ON_ERROR);
        /** @var array{startNodeId: string, endNodeId: string, topologicalOrder: list<string>, nodes: array<string, array{index: int}>} $index */
        $index = json_decode($compiled->json, associative: true, flags: \JSON_THROW_ON_ERROR);
        $graph = new ApprovalExecutionGraph($document->id, $index['startNodeId'], $index['endNodeId'], $document);
        $paths = [$graph->startNodeId => []];
        $joins = [];
        $steps = [];
        foreach ($index['topologicalOrder'] as $id) {
            if (!isset($paths[$id])) {
                continue;
            }
            $boundaries = $paths[$id];
            $scope = $joins[$id] ?? null;
            if ($scope !== null) {
                array_pop($boundaries);
            }
            $context = new NodeExecutionContext($sample->formJson, $scope, initiatorId: $sample->initiatorId, explainRouting: true);
            $execution = new ApprovalExecutionState($id, $id, ApprovalNodeExecutionStatus::Waiting, waitingScopeId: $scope?->id);
            $position = $index['nodes'][$id]['index'];
            $step = ['nodeId' => $id];
            try {
                $effect = $this->nodes->preview($document->nodes[$position], $position, $context);
                if ($effect instanceof AdvanceEffect && $effect->configurationPath !== null) {
                    $step['configurationPath'] = $effect->configurationPath;
                    if ($effect->unmatchedPaths !== []) {
                        $step['unmatchedPaths'] = $effect->unmatchedPaths;
                    }
                }
                if ($effect instanceof RequestApprovalEffect) {
                    $step += $this->previewApproval($effect->configuration, $context);
                    if (isset($step['problem'])) {
                        $steps[] = $step;

                        break;
                    }
                    $plan = $this->planner->advance($graph, $execution);
                } elseif ($effect instanceof CallSubflowEffect) {
                    $steps[] = $step + ['problem' => 'subflow'];

                    break;
                } else {
                    $plan = $this->planner->enter($graph, $execution, $effect, $boundaries);
                }
                $change = $plan->steps[array_key_last($plan->steps)];
                if ($change instanceof OpenScope) {
                    $branches = array_fill_keys(array_column($change->routes, 'connectionId'), ApprovalExecutionBranchStatus::Arrived);
                    $joins[$change->joinNodeId] = new ApprovalScopeSnapshot($id, 1, $branches);
                    $boundaries[] = $change->joinNodeId;
                }
                if ($change instanceof ActivateRoutes || $change instanceof OpenScope) {
                    $step['connectionIds'] = array_column($change->routes, 'connectionId');
                    foreach ($change->routes as $route) {
                        $paths[$route['nextNodeId']] = $boundaries;
                    }
                } elseif ($change instanceof CompleteGraph) {
                    $step['outcome'] = $change->outcome->value;
                } else {
                    $steps[] = $step + ['problem' => 'waiting'];

                    break;
                }
            } catch (HttpException $exception) {
                if ($exception->getStatusCode() >= 500) {
                    throw $exception;
                }
                $steps[] = $step + ['problem' => $exception->getErrorCode(), 'message' => $exception->getMessage()];

                break;
            }
            $steps[] = $step;
        }

        return $steps;
    }

    /**
     * @return array{policy: string, assigneeIds: non-empty-list<string>, problem?: string}
     */
    private function previewApproval(ApprovalNodeConfiguration $configuration, NodeExecutionContext $context): array
    {
        $assignees = $this->assignees->resolveAssignees($configuration, $context);
        $policy = $this->policies->get($configuration->policy, $configuration->policyVersion);
        $outcome = $policy->evaluate(array_fill(0, \count($assignees), ApprovalTaskStatus::Approved));
        $step = ['policy' => $configuration->policy, 'assigneeIds' => $assignees];

        return match ($outcome) {
            ApprovalOutcome::Approved => $step,
            ApprovalOutcome::Rejected => $step + ['problem' => 'policyRejected'],
            null => $step + ['problem' => 'policyPending'],
        };
    }
}
