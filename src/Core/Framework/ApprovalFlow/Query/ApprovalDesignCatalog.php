<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Query;

use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\ApprovalPolicyRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\AssigneeLimitedApprovalPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\BatchedApprovalPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\ApprovalTimeoutPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\NodeEffectType;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Registry\NodeTypeRegistry;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Component\DependencyInjection\ServiceLocator;

/**
 * Projects registered declarations for design tools, without asserting executor or publication availability.
 *
 * @phpstan-type NodeDescriptor array{key: string, type: string, version: string, labelSnippet: string, configurationSchema: string, configurationSchemaId: string, configurationSchemaHash: string, draftConfigurationSchema: string, outputPortsFrom?: string, ports: \stdClass, allowedEffects: list<string>}
 * @phpstan-type PolicyDescriptor array{key: string, type: string, version: string, labelSnippet: string, ordered: bool, maxAssignees?: positive-int}
 * @phpstan-type BusinessDescriptor array{key: string, type: string, version: string, labelSnippet: string, formSchema: string, formSchemaId: string, formSchemaHash: string, label?: string}
 *
 * @internal
 */
#[Package('framework')]
class ApprovalDesignCatalog
{
    /**
     * @param ServiceLocator<ApprovalTimeoutPolicy> $timeoutPolicies
     */
    public function __construct(
        private readonly NodeTypeRegistry $nodes,
        private readonly ApprovalBusinessTypeRegistry $businessTypes,
        private readonly ApprovalPolicyRegistry $policies,
        private readonly ServiceLocator $timeoutPolicies,
        private readonly string $graphSchema,
    ) {
    }

    /**
     * @return array{graphSchema: string, nodeTypes: list<NodeDescriptor>, businessTypes: list<BusinessDescriptor>, approvalPolicies: list<PolicyDescriptor>, timeoutPolicies: list<array{type: string, labelSnippet: string}>}
     */
    public function read(): array
    {
        $nodeTypes = $this->nodes->all();
        $businessTypes = $this->businessTypes->all();
        ksort($nodeTypes);
        ksort($businessTypes);
        $nodes = [];
        foreach ($nodeTypes as $key => $type) {
            $nodes[] = [
                'key' => $key,
                'type' => $type->type,
                'version' => $type->version,
                'labelSnippet' => $type->labelSnippet,
                'configurationSchema' => $type->configurationSchema,
                'configurationSchemaId' => $type->configurationSchemaId,
                'configurationSchemaHash' => $type->configurationSchemaHash,
                'draftConfigurationSchema' => $type->draftConfigurationSchema,
                'ports' => (object) $type->ports,
                ...($type->outputPortsFrom === null ? [] : ['outputPortsFrom' => $type->outputPortsFrom]),
                'allowedEffects' => array_map(static fn (NodeEffectType $effect): string => $effect->value, $type->allowedEffects),
            ];
        }
        $businesses = [];
        foreach ($businessTypes as $key => $type) {
            $businesses[] = [
                'key' => $key,
                'type' => $type->type,
                'version' => $type->version,
                'labelSnippet' => $type->labelSnippet,
                'formSchema' => $type->formSchema,
                'formSchemaId' => $type->formSchemaId,
                ...($type->label === null ? [] : ['label' => $type->label]),
                'formSchemaHash' => $type->formSchemaHash,
            ];
        }

        return [
            'graphSchema' => $this->graphSchema,
            'nodeTypes' => $nodes,
            'businessTypes' => $businesses,
            'approvalPolicies' => $this->approvalPolicies(),
            'timeoutPolicies' => $this->timeoutPolicyOptions(),
        ];
    }

    /**
     * @return list<array{type: string, labelSnippet: string}>
     */
    private function timeoutPolicyOptions(): array
    {
        $types = array_keys($this->timeoutPolicies->getProvidedServices());
        sort($types);

        return array_map(static fn (string $type): array => [
            'type' => $type,
            'labelSnippet' => 'sw-approval-flow.designer.timeoutPolicy.' . str_replace(':', '.', $type),
        ], $types);
    }

    /**
     * @return list<PolicyDescriptor>
     */
    private function approvalPolicies(): array
    {
        $policies = $this->policies->all();
        ksort($policies);
        $descriptors = [];
        foreach ($policies as $key => $policy) {
            $type = $policy->getType();
            $descriptors[] = [
                'key' => $key,
                'type' => $type,
                'version' => $policy->getVersion(),
                'ordered' => $policy instanceof BatchedApprovalPolicy,
                ...($policy instanceof AssigneeLimitedApprovalPolicy ? ['maxAssignees' => $policy->getMaxAssignees()] : []),
                'labelSnippet' => 'sw-approval-flow.designer.policy.' . str_replace(':', '.', $type),
            ];
        }

        return $descriptors;
    }
}
