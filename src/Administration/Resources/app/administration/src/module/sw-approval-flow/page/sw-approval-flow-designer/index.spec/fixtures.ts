/** @sw-package framework */
import { flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils';
import type { CanvasExtension } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalNodePresentation } from '../../../designer/approval-designer.service';
import ApprovalDesignerService from '../../../designer/approval-designer.service';
import type {
    ApprovalBusinessDescriptor,
    ApprovalDesignDraft,
    ApprovalDesignGraph,
    ApprovalNodeDescriptor,
    ApprovalGraphDiagnostic,
    ApprovalRoutePreview,
} from '../../../service/approval-flow-design.api.service';

/** @private */
export const preview = { names: {}, steps: [{ nodeId: 'approval', problem: 'waiting' }] };
/** @private */
export const definitionId = '11111111111111111111111111111111';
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
        diagnostics = [],
        diagnosticPath,
        businessTypes = [],
        withPreviewForm = false,
    }: {
        diagnostics?: ApprovalGraphDiagnostic[];
        diagnosticPath?: string;
        businessTypes?: ApprovalBusinessDescriptor[];
        withPreviewForm?: boolean;
    } = {},
) {
    const saveDraft = jest.fn<Promise<ApprovalDesignDraft>, [string, number, string]>();
    const previewRoute = jest.fn<Promise<ApprovalRoutePreview>, unknown[]>();
    const designer = new ApprovalDesignerService();
    designer.registerPreviewForm('payment:transfer', 'sw-finance-transfer-preview-fields');
    const focusCanvas = jest.fn();
    if (extension) {
        designer.registerExtension(extension);
    }
    for (const type of nodeTypes) {
        designer.registerNode(type.key, {
            settingsComponent: 'sw-approval-flow-node-settings',
            initialConfiguration: () => ({}),
            ...type.presentation,
        });
    }
    const component = await wrapTestComponent('sw-approval-flow-designer', { sync: true });
    const wrapper: VueWrapper = shallowMount(component, {
        props: { definitionId },
        global: {
            provide: {
                repositoryFactory: {
                    create: () => ({
                        get: jest.fn().mockResolvedValue({
                            draft: { revision: 3, graphJson: JSON.stringify(document) },
                        }),
                    }),
                },
                approvalDesignerService: designer,
                approvalFlowDesignApiService: {
                    catalog: jest.fn().mockResolvedValue({ nodeTypes, businessTypes }),
                    saveDraft,
                    previewRoute,
                    diagnose: jest.fn().mockResolvedValue(diagnostics),
                },
                acl: { can: () => canEdit },
            },
            mocks: { $route: { query: { diagnostic: diagnosticPath } } },
            stubs: {
                KeepAlive: false,
                'sw-page': {
                    template: '<div><slot name="smart-bar-actions"/><slot name="content"/></div>',
                },
                'sw-approval-flow-canvas': {
                    name: 'sw-approval-flow-canvas',
                    methods: { focus: focusCanvas },
                    props: [
                        'document',
                        'readOnly',
                        'preview',
                        'canInsert',
                        'nodeActionIds',
                        'selectedId',
                        'selectedConnection',
                    ],
                    template: `<section class="canvas">
                        <button class="select-output" @click="$emit('select-output', 'start', 'out')">Branch</button>
                        <button class="select-start" @click="$emit('select-node', 'start')">Start</button>
                        <button class="move-node" @click="$emit('move-node', 'approval', { x: 50, y: 0 })">Move</button>
                        <button v-if="canInsert" class="insert-on-line" @click="$emit('insert-node', 'line', $event.currentTarget)">Insert</button>
                        <button
                            v-for="nodeId in nodeActionIds"
                            :key="nodeId"
                            :data-node-actions="nodeId"
                            @click="$emit('open-node-actions', nodeId, $event.currentTarget)"
                        >Actions</button>
                        <output>{{ document.nodes[0].position.x }}</output>
                        <output class="node-count">{{ document.nodes.length }}</output>
                    </section>`,
                },
                'sw-approval-flow-route-preview': {
                    name: 'sw-approval-flow-route-preview',
                    props: [
                        'graph',
                        'preview',
                        'formComponent',
                        'views',
                    ],
                    data: () => ({ result: preview }),
                    template: `<div>
                        <button class="trace" @click="$emit('trace', result)">Run</button>
                        <button class="follow" @click="$emit('trace', { steps: [{ nodeId: 'start', connectionIds: ['line'] }], names: {} })">Trial branch</button>
                        <button class="focus" @click="$emit('focus-node', 'approval')">Focus</button>
                        <button class="close" @click="$emit('close')">Close</button>
                    </div>`,
                },
                'sw-approval-flow-node-settings': {
                    name: 'sw-approval-flow-node-settings',
                    props: ['settingsFocus', 'node'],
                    template: `<div>
                        <button class="change-business" @click="$emit('select-business', 'purchase:order')">Purchase</button>
                        <button class="update-limit" @click="$emit('update:configuration', { ...node.config, limits: [3000] })">Change limit</button>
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
                'mt-text-field': true,
                'mt-loader': true,
                'mt-icon': true,
                ...(withPreviewForm && {
                    'sw-approval-flow-route-preview': await wrapTestComponent('sw-approval-flow-route-preview', {
                        sync: true,
                    }),
                    'sw-finance-transfer-preview-fields': await wrapTestComponent('sw-finance-transfer-preview-fields', {
                        sync: true,
                    }),
                    'sw-entity-single-select': {
                        template: `<button class="requester" @click="$emit('update:value', 'alice')">Alice</button>`,
                    },
                    'mt-text-field': {
                        props: ['modelValue'],
                        template: `<input :value="modelValue" @input="$emit('update:model-value', $event.target.value)">`,
                    },
                }),
            },
        },
    });
    await flushPromises();

    return { wrapper, saveDraft, focusCanvas, previewRoute };
}
