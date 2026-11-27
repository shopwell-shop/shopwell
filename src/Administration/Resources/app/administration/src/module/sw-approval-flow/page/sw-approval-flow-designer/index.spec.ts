/** @sw-package framework */
import { flushPromises, shallowMount } from '@vue/test-utils';
import type { CanvasExtension } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalNodeInsertion, ApprovalNodePresentation } from '../../designer/approval-designer.service';
import { registerConditionNode } from '../../designer/approval-condition.extension';
import ApprovalDesignerService from '../../designer/approval-designer.service';
import type {
    ApprovalBusinessDescriptor,
    ApprovalDesignDraft,
    ApprovalDesignGraph,
    ApprovalNodeDescriptor,
    ApprovalGraphDiagnostic,
} from '../../service/approval-flow-design.api.service';

const preview = { names: {}, steps: [{ nodeId: 'approval', problem: 'waiting' }] };
const definitionId = '11111111111111111111111111111111';
const graph: ApprovalDesignGraph = {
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

const subflow: ApprovalNodeDescriptor = {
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

function connectedGraph(): ApprovalDesignGraph {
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

async function createWrapper(
    canEdit = true,
    document = graph,
    nodeTypes: (ApprovalNodeDescriptor & { presentation?: Partial<ApprovalNodePresentation> })[] = [],
    extension?: CanvasExtension<ApprovalDesignGraph>,
    {
        diagnostics = [],
        diagnosticPath,
        businessTypes = [],
    }: {
        diagnostics?: ApprovalGraphDiagnostic[];
        diagnosticPath?: string;
        businessTypes?: ApprovalBusinessDescriptor[];
    } = {},
) {
    const saveDraft = jest.fn<Promise<ApprovalDesignDraft>, [string, number, string]>();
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
    const wrapper = shallowMount(component, {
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
                    diagnose: jest.fn().mockResolvedValue(diagnostics),
                },
                acl: { can: () => canEdit },
            },
            mocks: { $route: { query: { diagnostic: diagnosticPath } } },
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
                    props: ['settingsFocus'],
                    template: `<div>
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
                'mt-text-field': true,
                'mt-loader': true,
                'mt-icon': true,
            },
        },
    });
    await flushPromises();

    return { wrapper, saveDraft, focusCanvas };
}

function buttonWithLabel(wrapper: Awaited<ReturnType<typeof createWrapper>>['wrapper'], label: string) {
    const snippet = `sw-approval-flow.designer.${label}`;
    const button = wrapper
        .findAll('button')
        .find((item) => item.text() === snippet || item.attributes('aria-label') === snippet);
    if (!button) {
        throw new Error(`Designer button not found: ${label}`);
    }

    return button;
}

describe('approval flow designer', () => {
    it('projects a trial onto the canvas and restores the draft view on close', async () => {
        const document = connectedGraph();
        document.nodes[0].config.businessType = 'payment:transfer';
        const { wrapper, focusCanvas, saveDraft } = await createWrapper(true, document);

        await wrapper.get('[aria-pressed="false"][variant="secondary"]').trigger('click');
        const panel = wrapper.getComponent({ name: 'sw-approval-flow-route-preview' });
        expect(panel.props('formComponent')).toBe('sw-finance-transfer-preview-fields');
        expect(panel.props('graph')).toEqual(document);

        await panel.get('.trace').trigger('click');
        await panel.get('.focus').trigger('click');
        await flushPromises();
        const canvas = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(canvas.props('preview')).toEqual(preview);
        expect(focusCanvas).toHaveBeenCalledWith('node', 'approval');

        await panel.get('.follow').trigger('click');
        await flushPromises();
        await canvas.get('.select-output').trigger('click');
        await flushPromises();
        expect(wrapper.findComponent({ name: 'sw-approval-flow-route-preview' }).exists()).toBe(true);
        await panel.get('.close').trigger('click');
        await flushPromises();
        expect(canvas.props('preview')).toBeNull();
        expect(saveDraft).not.toHaveBeenCalled();
        wrapper.unmount();
    });

    it('keeps the edited document after a revision conflict', async () => {
        const { wrapper, saveDraft } = await createWrapper();
        saveDraft.mockRejectedValue({ response: { status: 409 } });
        const saveButton = buttonWithLabel(wrapper, 'save');

        await wrapper.get('.move-node').trigger('click');
        await saveButton.trigger('click');
        await flushPromises();

        expect(saveDraft).toHaveBeenCalledWith(definitionId, 3, expect.any(String));
        expect(wrapper.get('[role="alert"]').text()).toContain('sw-approval-flow.designer.conflict');
        expect(wrapper.get('output').text()).toBe('50');
        expect(saveButton.attributes('disabled')).toBeUndefined();
    });

    it('keeps saved edits in the undo history and sends the new revision on the next save', async () => {
        const { wrapper, saveDraft } = await createWrapper();
        saveDraft.mockResolvedValue({ definitionId, revision: 4, graphJson: JSON.stringify(graph), diagnostics: [] });
        const saveButton = buttonWithLabel(wrapper, 'save');
        const undoButton = buttonWithLabel(wrapper, 'undo');

        await wrapper.get('.move-node').trigger('click');
        await saveButton.trigger('click');
        await flushPromises();
        expect(saveButton.attributes('disabled')).toBeDefined();

        await undoButton.trigger('click');
        await saveButton.trigger('click');
        await flushPromises();
        expect(saveDraft).toHaveBeenLastCalledWith(definitionId, 4, JSON.stringify(graph));
    });

    it('lets viewers inspect the graph and rejects canvas edit events', async () => {
        const { wrapper, saveDraft } = await createWrapper(false);

        await wrapper.get('.move-node').trigger('click');

        expect(wrapper.get('output').text()).toBe('0');
        expect(wrapper.text()).not.toContain('sw-approval-flow.designer.save');
        expect(saveDraft).not.toHaveBeenCalled();
    });

    it('inserts on the chosen line, deletes from the card and allows undo', async () => {
        const { wrapper, saveDraft } = await createWrapper(true, connectedGraph(), [subflow]);
        saveDraft.mockResolvedValue({ definitionId, revision: 4, graphJson: JSON.stringify(graph), diagnostics: [] });

        await wrapper.get('.insert-on-line').trigger('click');
        const option = wrapper.get('.node-picker button');
        expect(option.text()).toBe(subflow.labelSnippet);
        await option.trigger('click');
        expect(wrapper.get('.node-count').text()).toBe('3');
        expect(wrapper.find('.node-picker').exists()).toBe(false);
        const cardsWithActions = wrapper.findAll('[data-node-actions]');
        expect(cardsWithActions).toHaveLength(2);
        await cardsWithActions[1].trigger('click');
        const remove = wrapper.get('.sw-approval-flow-designer__canvas-menu button');
        expect(remove.text()).toBe('sw-approval-flow.designer.removeNode');
        await remove.trigger('click');
        expect(wrapper.get('.node-count').text()).toBe('2');
        await buttonWithLabel(wrapper, 'undo').trigger('click');
        expect(wrapper.get('.node-count').text()).toBe('3');

        await buttonWithLabel(wrapper, 'save').trigger('click');
        const [[, , payload]] = saveDraft.mock.calls;
        const saved = JSON.parse(payload) as ApprovalDesignGraph;
        const inserted = saved.nodes.find((node) => node.type === subflow.type);
        expect(saved.connections).toEqual([
            expect.objectContaining({ source: 'start', target: inserted?.id }),
            expect.objectContaining({ source: inserted?.id, target: 'approval' }),
        ]);
    });
    it('renders plugin actions for their target node and dispatches them through the session', async () => {
        const inspect = jest.fn();
        const extension: CanvasExtension<ApprovalDesignGraph> = {
            name: 'example:approval-actions',
            setup({ commands, ui }) {
                commands.register({
                    name: 'example:inspect',
                    mutatesDocument: false,
                    execute(document, payload) {
                        inspect(payload);

                        return document;
                    },
                });
                ui.registerAction({
                    name: 'example:inspect',
                    position: 'node-menu',
                    labelKey: 'example.approval.inspect',
                    command: 'example:inspect',
                    order: 10,
                    when: (_state, { nodeId }) => nodeId === 'plugin-node',
                });
            },
        };
        const { wrapper } = await createWrapper(
            true,
            {
                ...graph,
                nodes: [graph.nodes[0], { ...graph.nodes[0], id: 'plugin-node' }],
            },
            [],
            extension,
        );

        await wrapper.get('[data-node-actions="approval"]').trigger('click');
        expect(wrapper.findAll('.sw-approval-flow-designer__canvas-menu button').map((button) => button.text())).toEqual([
            'sw-approval-flow.designer.removeNode',
        ]);

        await wrapper.get('[data-node-actions="plugin-node"]').trigger('click');
        const actions = wrapper.findAll('.sw-approval-flow-designer__canvas-menu button');
        expect(actions.map((button) => button.text())).toEqual([
            'example.approval.inspect',
            'sw-approval-flow.designer.removeNode',
        ]);
        await actions[0].trigger('click');

        expect(inspect).toHaveBeenCalledWith({ nodeId: 'plugin-node' });
        expect(wrapper.find('.sw-approval-flow-designer__canvas-menu').exists()).toBe(false);
    });

    it('routes a multi-output node through its registered insertion command', async () => {
        const insert = jest.fn();
        const extension: CanvasExtension<ApprovalDesignGraph> = {
            name: 'example:conditional-routing',
            setup({ commands }) {
                commands.register({
                    name: 'example:insert-condition',
                    execute(document, payload) {
                        const { node, connectionId, nextConnectionId } = payload as ApprovalNodeInsertion;
                        insert(connectionId, node.ports);
                        const [line] = document.connections;
                        document.nodes.push(node);
                        document.connections.push({
                            ...line,
                            id: nextConnectionId,
                            source: node.id,
                            sourcePort: 'yes',
                        });
                        line.target = node.id;
                        line.targetPort = 'in';

                        return document;
                    },
                });
            },
        };
        const condition = {
            ...subflow,
            type: 'example:condition',
            key: 'example:condition@1.0.0',
            labelSnippet: 'Conditional branch',
            ports: { in: 'input', yes: 'output', no: 'output' } as const,
            presentation: { insertCommand: 'example:insert-condition' },
        };
        const { wrapper } = await createWrapper(true, connectedGraph(), [condition], extension);

        await wrapper.get('.insert-on-line').trigger('click');
        await wrapper.get('[data-node-option="example:condition@1.0.0"]').trigger('click');

        expect(insert).toHaveBeenCalledWith('line', [
            expect.objectContaining({ id: 'in', direction: 'input' }),
            expect.objectContaining({ id: 'yes', direction: 'output' }),
            expect.objectContaining({ id: 'no', direction: 'output' }),
        ]);
        expect(wrapper.get('.node-count').text()).toBe('3');
        await buttonWithLabel(wrapper, 'undo').trigger('click');
        expect(wrapper.get('.node-count').text()).toBe('2');
    });
});

describe('locating approval graph diagnostics', () => {
    const diagnostics: ApprovalGraphDiagnostic[] = [
        {
            category: 'draft',
            code: 'parallel_branch_escapes',
            path: '/connections/0/target',
            message: 'Connect the branch to its join.',
        },
        { category: 'draft', code: 'parallel_split_output', path: '/nodes/1/ports/0', message: 'Connect the outlet.' },
    ];

    it('locates an incompatible branch immediately after a business change and clears it on undo', async () => {
        const doc = connectedGraph();
        doc.nodes[0].config.businessType = 'payment:transfer';
        doc.nodes[1].type = 'core:condition';
        doc.nodes[1].config = {
            branches: [{ id: 'finance', label: 'Finance', groups: [[{ field: 'amount', operator: '>=', value: 100 }]] }],
        };
        const designer = new ApprovalDesignerService();
        registerConditionNode(designer);
        const start = { ...subflow, type: 'core:start', key: 'core:start@1.0.0' };
        const condition = {
            ...subflow,
            type: 'core:condition',
            key: 'core:condition@1.0.0',
            presentation: {
                view: designer.getNode('core:condition@1.0.0')?.view,
            },
        };
        const businessTypes = ['payment:transfer', 'purchase:order'].map((type) => ({
            key: type + '@1.0.0',
            type,
            version: '1.0.0',
            labelSnippet: type,
            formSchemaId: type,
            formSchemaHash: '',
            formSchema: JSON.stringify({
                properties:
                    type === 'payment:transfer'
                        ? { amount: { type: 'integer', 'x-shopwell-condition': { operators: ['>='] } } }
                        : {},
            }),
        }));
        const { wrapper, saveDraft } = await createWrapper(true, doc, [start, condition], undefined, { businessTypes });
        expect(wrapper.find('.sw-approval-flow-designer__diagnostics li').exists()).toBe(false);
        await wrapper.get('.select-start').trigger('click');
        await wrapper.get('.change-business').trigger('click');
        const issue = wrapper.get('.sw-approval-flow-designer__diagnostics li');
        expect(issue.text()).toContain('Finance · amount');
        await issue.get('button').trigger('click');
        expect(wrapper.get('.focused-rule').text()).toBe('/branches/0/groups/0/0');
        await buttonWithLabel(wrapper, 'undo').trigger('click');
        expect(wrapper.find('.sw-approval-flow-designer__diagnostics li').exists()).toBe(false);
        expect(saveDraft).not.toHaveBeenCalled();
        wrapper.unmount();
    });

    it('locates an incoming diagnostic from the definition and selects a node from the diagnostics list', async () => {
        const { wrapper, focusCanvas } = await createWrapper(true, connectedGraph(), [], undefined, {
            diagnostics,
            diagnosticPath: diagnostics[0].path,
        });

        expect(wrapper.getComponent({ name: 'sw-approval-flow-canvas' }).props('selectedConnection')).toBe('line');
        expect(focusCanvas).toHaveBeenCalledWith('connection', 'line');

        await wrapper.get('.sw-approval-flow-designer__diagnostics li:nth-child(2) button').trigger('click');

        expect(wrapper.getComponent({ name: 'sw-approval-flow-canvas' }).props('selectedId')).toBe('approval');
        expect(focusCanvas).toHaveBeenCalledWith('node', 'approval');
    });
});
