/** @sw-package framework */
import { flushPromises, shallowMount } from '@vue/test-utils';
import type ApprovalFlowDesigner from '../index';
import type { CanvasExtension } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalNodePresentation } from '../../../designer/approval-designer.service';
import ApprovalDesignerService from '../../../designer/approval-designer.service';
import type {
    ApprovalBusinessDescriptor,
    ApprovalDesignCatalog,
    ApprovalDesignDraft,
    ApprovalDesignGraph,
    ApprovalNodeDescriptor,
    ApprovalGraphDiagnostic,
    ApprovalPolicyDescriptor,
} from '../../../approval-flow-design.types';

/** @private */
export const definitionId = '11111111111111111111111111111111' as EntityKey<'approval_flow_definition'>;
/** @private */
export const graph: ApprovalDesignGraph = {
    id: 'transfer',
    schemaVersion: '1.0.0',
    meta: { name: 'Transfer review', editingMode: 'free', formSchemaRef: 'payment:transfer' },
    nodes: [
        {
            id: 'approval',
            type: 'core:approval',
            typeVersion: '1.0.0',
            config: {},
            ports: [],
            extensions: {},
            position: { x: 0, y: 0 },
        },
    ],
    connections: [],
    layout: { algorithm: 'core:layered', nodes: [] },
    extensions: {},
};

/** @private */
export const subflow: ApprovalNodeDescriptor = {
    type: 'core:subflow',
    key: 'core:subflow@1.0.0',
    version: '1.0.0',
    labelSnippet: 'Subflow',
    configurationSchema: '{}',
    configurationSchemaId: '',
    configurationSchemaHash: '',
    draftConfigurationSchema: '{}',
    ports: { in: 'input', out: 'output' },
    allowedEffects: ['callSubflow', 'advance'],
};

/** @private */
export function connectedGraph(): ApprovalDesignGraph {
    const entry = {
        ...graph.nodes[0],
        id: 'start',
        type: 'core:start',
        ports: [
            { id: 'out', direction: 'output' as const, channel: 'control' as const, cardinality: 'one' as const },
        ],
    };
    const approval = {
        ...graph.nodes[0],
        ports: [
            { id: 'in', direction: 'input' as const, channel: 'control' as const, cardinality: 'one' as const },
        ],
        position: { x: 0, y: 152 },
    };
    return {
        ...graph,
        meta: { ...graph.meta, editingMode: 'oa' },
        nodes: [entry, approval],
        connections: [
            {
                id: 'line',
                source: 'start',
                sourcePort: 'out',
                target: 'approval',
                targetPort: 'in',
                condition: { kind: 'always' },
                extensions: {},
            },
        ],
    };
}

/** @private */
export async function createWrapper(
    canEdit = true,
    document = graph,
    nodeTypes: (ApprovalNodeDescriptor & { presentation?: Partial<ApprovalNodePresentation> })[] = [],
    extension?: CanvasExtension<ApprovalDesignGraph>,
    {
        designer = new ApprovalDesignerService(),
        diagnostics = [],
        diagnosticPath,
        nodeId,
        businessTypes = [],
        approvalPolicies = [],
        timeoutPolicies = [],
        stubs = {},
    }: {
        designer?: ApprovalDesignerService;
        diagnostics?: ApprovalGraphDiagnostic[];
        diagnosticPath?: string;
        nodeId?: string;
        businessTypes?: ApprovalBusinessDescriptor[];
        approvalPolicies?: ApprovalPolicyDescriptor[];
        timeoutPolicies?: ApprovalDesignCatalog['timeoutPolicies'];
        stubs?: Record<string, object | boolean>;
    } = {},
) {
    const saveDraft = jest.fn<Promise<ApprovalDesignDraft>, [string, number, string]>();
    const focusCanvas = jest.fn();
    const getDefinition = jest.fn().mockResolvedValue({
        draft: { revision: 3, graphJson: JSON.stringify(document) },
    });
    if (extension) {
        designer.registerExtension(extension);
    }
    for (const type of nodeTypes) {
        if (designer.getNode(type.key)) {
            continue;
        }

        designer.registerNode(type.key, {
            settingsComponent: 'sw-approval-flow-node-settings',
            initialConfiguration: () => ({}),
            ...type.presentation,
        });
    }
    const component = (await wrapTestComponent('sw-approval-flow-designer', { sync: true })) as typeof ApprovalFlowDesigner;
    const wrapper = shallowMount(component, {
        props: { definitionId },
        global: {
            provide: {
                repositoryFactory: {
                    create: () => ({ get: getDefinition }),
                },
                approvalDesignerService: designer,
                approvalFlowDesignApiService: {
                    catalog: jest.fn().mockResolvedValue({ nodeTypes, businessTypes, approvalPolicies, timeoutPolicies }),
                    saveDraft,
                    diagnose: jest.fn().mockResolvedValue(diagnostics),
                },
                acl: { can: () => canEdit },
            },
            mocks: { $route: { query: { diagnostic: diagnosticPath, node: nodeId } } },
            stubs: {
                'sw-page': {
                    template: '<div><slot name="smart-bar-actions"/><slot name="content"/></div>',
                },
                'sw-approval-flow-canvas': {
                    name: 'sw-approval-flow-canvas',
                    methods: { focus: focusCanvas },
                    props: [
                        'document',
                        'readOnly',
                        'canInsert',
                        'nodeActionIds',
                        'edgeActionIds',
                        'selectedId',
                        'selectedConnection',
                    ],
                    template: `<section class="canvas">
                        <button class="select-approval" @click="$emit('select-node', 'approval')">Review</button>
                        <button class="select-start" @click="$emit('select-node', 'start')">Start</button>
                        <button class="move-node" @click="$emit('move-node', 'approval', { x: 50, y: 0 })">Move</button>
                        <button v-if="canInsert" class="insert-on-line" @click="$emit('insert-node', 'line', $event.currentTarget)">Insert</button>
                        <button
                            v-for="nodeId in nodeActionIds"
                            :key="nodeId"
                            :data-node-actions="nodeId"
                            @click="$emit('open-node-actions', nodeId, $event.currentTarget)"
                        >Actions</button>
                        <button
                            v-for="id in edgeActionIds"
                            :key="id"
                            :data-edge-actions="id"
                            @click="$emit('open-edge-actions', id, $event.currentTarget)"
                        >More</button>
                        <output>{{ document.nodes[0].position.x }}</output>
                        <output class="node-count">{{ document.nodes.length }}</output>
                    </section>`,
                },
                'sw-approval-flow-node-name': await wrapTestComponent('sw-approval-flow-node-name', { sync: true }),
                'sw-approval-flow-node-settings': {
                    name: 'sw-approval-flow-node-settings',
                    props: ['settingsFocus', 'businessTypes'],
                    template: `<div>
                        <button
                            v-for="business in businessTypes"
                            :key="business.key"
                            :data-version="business.version"
                            @click="$emit('select-business', business.type, business.formSchemaId)"
                        >{{ business.version }}</button>
                        <button class="change-business" @click="$emit('select-business', 'purchase:order')">Purchase</button>
                        <output class="focused-rule">{{ settingsFocus?.path }}</output>
                    </div>`,
                },
                'sw-approval-flow-node-picker': {
                    props: ['options'],
                    template: `<div class="node-picker"><button
                        v-for="option in options"
                        :key="option.value"
                        :data-node-option="option.value"
                        @click="$emit('select', option.value)"
                    >{{ option.label }}</button></div>`,
                },
                'mt-floating-ui': { template: '<div><slot/></div>' },
                'mt-button': { template: '<button><slot/></button>' },
                'mt-banner': { template: '<div role="alert"><slot/></div>' },
                'mt-select': true,
                'mt-text-field': {
                    props: ['label', 'modelValue', 'disabled'],
                    template: `<input :aria-label="label" :value="modelValue" :disabled="disabled" @input="$emit('update:modelValue', $event.target.value)"/>`,
                },
                'mt-loader': true,
                'mt-icon': true,
                ...stubs,
            },
        },
    });
    await flushPromises();

    return { wrapper, saveDraft, focusCanvas, getDefinition };
}
