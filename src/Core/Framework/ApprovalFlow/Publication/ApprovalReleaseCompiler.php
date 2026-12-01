<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Publication;

use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\NodeExecutorRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\ApprovalPolicyRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\ApprovalAssigneeSource;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\ApprovalTimeoutPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonDecoder;
use Shopwell\Core\Framework\ApprovalFlow\Graph\DraftGraph;
use Shopwell\Core\Framework\ApprovalFlow\Node\Compilation\NodeCompilerRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Publication\Artifact\ArtifactManifestLoader;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Component\DependencyInjection\ServiceLocator;

/**
 * @phpstan-import-type NodePlan from NodePlanCompiler
 *
 * @internal
 */
#[Package('framework')]
class ApprovalReleaseCompiler
{
    /**
     * @param ServiceLocator<ApprovalAssigneeSource> $assigneeSources
     * @param ServiceLocator<ApprovalTimeoutPolicy> $timeoutPolicies
     */
    public function __construct(
        private readonly NodePlanCompiler $nodePlanCompiler,
        private readonly NodeCompilerRegistry $nodeCompilers,
        private readonly NodeExecutorRegistry $nodeExecutors,
        private readonly GraphJsonDecoder $jsonDecoder,
        private readonly ArtifactManifestLoader $artifacts,
        private readonly ApprovalPolicyRegistry $policies,
        private readonly ServiceLocator $assigneeSources,
        private readonly ServiceLocator $timeoutPolicies,
    ) {
    }

    public function compile(DraftGraph $draft): CompiledApprovalRelease
    {
        $nodePlan = $this->nodePlanCompiler->compile($draft);
        /** @var NodePlan $plan */
        $plan = $this->jsonDecoder->decode($nodePlan->json);
        $classes = [$this::class, $this->nodePlanCompiler::class, $this->artifacts::class, ...$nodePlan->serviceClasses];
        foreach ($plan->nodes as $node) {
            $classes[] = $this->nodeCompilers->get($node->type, $node->typeVersion)::class;
            $classes[] = $this->nodeExecutors->get($node->type, $node->typeVersion)::class;
        }

        foreach ($plan->policies as $policy) {
            $classes[] = $this->policies->get($policy->type, $policy->version)::class;
        }

        foreach ($nodePlan->assigneeSourceIds as $identity) {
            $classes[] = $this->assigneeSources->get($identity)::class;
        }

        $bindings = [];
        foreach ($nodePlan->timeoutPolicyTypes as $type) {
            $bindings['approval_flow.timeout_policy/' . $type] = $this->timeoutPolicies->get($type)::class;
        }

        return new CompiledApprovalRelease($nodePlan, $this->artifacts->load($classes, $bindings));
    }
}
