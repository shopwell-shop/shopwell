/** @sw-package framework */
import { flushPromises } from '@vue/test-utils';
import type { CanvasExtension } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalNodeInsertion } from '../../../designer/approval-designer.service';
import { approvalNodeNameExtension } from '../../../designer/approval-node-name.extension';
import { registerConditionNode } from '../../../designer/approval-condition.extension';
import ApprovalDesignerService from '../../../designer/approval-designer.service';
import type { ApprovalDesignGraph, ApprovalGraphDiagnostic } from '../../../approval-flow-design.types';
import { connectedGraph, createWrapper, definitionId, graph, subflow } from './fixtures';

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
    /**
     * @regression
     * @see https://github.com/shopwell-shop/shopwell/blob/ce836af32cda828c747bfa4e7914c105993fec35/src/Administration/Resources/app/administration/src/module/sw-approval-flow/page/sw-approval-flow-designer/index.ts#L263
     * @seeException The audit reproduced this against the linked revision before the fix.
     */
    it('disposes the previous draft when opening a definition that fails to load', async () => {
        const dispose = jest.fn();
        const { wrapper, getDefinition } = await createWrapper(
            true,
            connectedGraph(),
            [],
            {
                name: 'example:session-lifecycle',
                setup: () => dispose,
            },
            {
                stubs: {
                    'sw-page': { template: '<div><slot name="smart-bar-header"/><slot name="content"/></div>' },
                },
            },
        );
        expect(wrapper.get('h2').text()).toBe('Transfer review');

        getDefinition.mockRejectedValueOnce(new Error('Draft unavailable'));
        await wrapper.setProps({ definitionId: '22222222222222222222222222222222' });
        await flushPromises();

        expect(wrapper.get('[role="alert"]').text()).toContain('sw-approval-flow.design.detailError');
        expect(wrapper.get('h2').text()).toBe('sw-approval-flow.designer.title');
        expect(dispose).toHaveBeenCalledTimes(1);
        wrapper.unmount();
        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it('saves the selected version of a registered voting policy and retains unavailable draft versions', async () => {
        const type = 'example:majority';
        const approvalPolicies = ['1.0.0', '2.0.0'].map((version) => ({
            key: `${type}@${version}`,
            type,
            version,
            labelSnippet: 'sw-approval-flow.designer.policy.example.majority',
            ordered: false,
        }));
        const document = connectedGraph();
        document.nodes[1].config.policy = { kind: type, version: '0.9.0', reject: 'veto' };
        const approval = { ...subflow, key: 'core:approval@1.0.0', type: 'core:approval' };
        const { wrapper, saveDraft } = await createWrapper(true, document, [approval], undefined, {
            approvalPolicies,
            stubs: {
                'sw-approval-flow-node-settings': await wrapTestComponent('sw-approval-flow-node-settings', { sync: true }),
                'mt-select': {
                    props: ['modelValue', 'options'],
                    template: `<select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)">
                        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>`,
                },
            },
        });
        saveDraft.mockResolvedValue({ definitionId, revision: 4, graphJson: '', diagnostics: [] });
        await wrapper.get('.select-approval').trigger('click');
        const select = wrapper.get<HTMLSelectElement>('select');
        expect(select.element.value).toBe('example:majority@0.9.0');
        expect(select.findAll('option').map((option) => option.text())).toEqual([
            expect.stringContaining(' · 1.0.0'),
            expect.stringContaining(' · 2.0.0'),
            'example:majority@0.9.0',
        ]);

        await select.setValue('example:majority@2.0.0');
        await buttonWithLabel(wrapper, 'save').trigger('click');
        await flushPromises();
        const saved = JSON.parse(saveDraft.mock.calls[0][2]) as ApprovalDesignGraph;
        expect(saved.nodes[1].config.policy).toEqual({ kind: type, version: '2.0.0', reject: 'veto' });
    });

    /**
     * @behavior
     * @see src/Core/Framework/ApprovalFlow/docs/public-surface.md
     * @seeException The approval task time limits contract defines how the designer stores a registered type.
     */
    it('saves the selected timeout policy and retains it if the extension is later removed', async () => {
        const core = { type: 'core:notify', labelSnippet: 'notify' };
        const extension = { type: 'example:reminder', labelSnippet: 'reminder' };
        const approval = { ...subflow, type: 'core:approval', key: 'core:approval@1.0.0' };
        const settings = await wrapTestComponent('sw-approval-flow-node-settings', { sync: true });
        const stubs = {
            'sw-approval-flow-node-settings': settings,
            'mt-select': {
                props: [
                    'label',
                    'modelValue',
                    'options',
                    'disabled',
                ],
                template: `<select :aria-label="label" :value="modelValue" :disabled="disabled" @change="$emit('update:modelValue', $event.target.value)">
                    <option v-for="option in options" :value="option.value" :disabled="option.disabled">{{ option.label }}</option>
                </select>`,
            },
            'mt-number-field': {
                props: ['modelValue', 'hint'],
                template: `<label>{{ hint }}<input type="number" :value="modelValue" @input="$emit('update:modelValue', $event.target.valueAsNumber)"></label>`,
            },
        };
        const { wrapper, saveDraft } = await createWrapper(true, connectedGraph(), [approval], undefined, {
            timeoutPolicies: [core, extension],
            stubs,
        });
        saveDraft.mockResolvedValue({ definitionId, revision: 4, graphJson: '', diagnostics: [] });
        const selector = 'select[aria-label="sw-approval-flow.designer.timeoutAction"]';
        await wrapper.get('.select-approval').trigger('click');
        expect(wrapper.find(selector).exists()).toBe(false);
        await wrapper.get('input[type="number"]').setValue(15);
        expect(wrapper.get<HTMLSelectElement>(selector).element.value).toBe(core.type);
        await wrapper.get(selector).setValue(extension.type);
        await buttonWithLabel(wrapper, 'save').trigger('click');
        await flushPromises();
        const saved = JSON.parse(saveDraft.mock.calls[0][2]) as ApprovalDesignGraph;
        expect(saved.nodes[1].config.timeout).toEqual({ minutes: 15, policy: extension.type });
        wrapper.unmount();

        const { wrapper: reopened } = await createWrapper(true, saved, [approval], undefined, {
            timeoutPolicies: [core],
            stubs,
        });
        await reopened.get('.select-approval').trigger('click');
        const select = reopened.get<HTMLSelectElement>(selector);
        expect(select.element.value).toBe(extension.type);
        expect(select.get('option:checked').attributes('disabled')).toBeDefined();
        await select.setValue(core.type);
        expect(reopened.find(selector).exists()).toBe(false);
        expect(reopened.text()).toContain('sw-approval-flow.designer.timeoutSummary');
        await reopened.get('input[type="number"]').setValue(0);
        expect(reopened.text()).not.toContain('sw-approval-flow.designer.timeoutSummary');
        reopened.unmount();
    });

    it('saves node names through the editor and restores the default title when cleared', async () => {
        const { wrapper, saveDraft } = await createWrapper(true, connectedGraph(), [], approvalNodeNameExtension);
        saveDraft.mockResolvedValue({ definitionId, revision: 4, graphJson: '', diagnostics: [] });
        await wrapper.get('.select-approval').trigger('click');
        const input = wrapper.get('input[aria-label="sw-approval-flow.designer.nodeName"]');
        await input.setValue('Finance review');
        expect(wrapper.get('.sw-approval-flow-designer__settings-header h3').text()).toBe('Finance review');
        await buttonWithLabel(wrapper, 'save').trigger('click');
        await flushPromises();
        const saved = JSON.parse(saveDraft.mock.calls[0][2]) as ApprovalDesignGraph;
        expect(saved.nodes.find((node) => node.id === 'approval')?.name).toBe('Finance review');

        await input.setValue('');
        await buttonWithLabel(wrapper, 'save').trigger('click');
        await flushPromises();
        const cleared = JSON.parse(saveDraft.mock.calls[1][2]) as ApprovalDesignGraph;
        expect(cleared.nodes.find((node) => node.id === 'approval')).not.toHaveProperty('name');
        await buttonWithLabel(wrapper, 'undo').trigger('click');
        expect(wrapper.get('.sw-approval-flow-designer__settings-header h3').text()).toBe('Finance review');
    });

    it('reads a third-party node name without the naming extension', async () => {
        const document = connectedGraph();
        Object.assign(document.nodes[1], { type: 'example:review', name: 'Compliance review' });
        const { wrapper } = await createWrapper(true, document);
        await wrapper.get('.select-approval').trigger('click');

        expect(wrapper.get('.sw-approval-flow-designer__settings-header h3').text()).toBe('Compliance review');
        expect(wrapper.find('input[aria-label="sw-approval-flow.designer.nodeName"]').exists()).toBe(false);
    });

    it('shows the selected node name read-only for a viewer', async () => {
        const document = connectedGraph();
        document.nodes[0].name = 'Application';
        const { wrapper } = await createWrapper(false, document, [], approvalNodeNameExtension);
        await wrapper.get('.select-approval').trigger('click');
        const field = () => wrapper.get<HTMLInputElement>('input[aria-label="sw-approval-flow.designer.nodeName"]');
        expect(field().element.disabled).toBe(true);
        expect(field().element.value).toBe('');

        await wrapper.get('.select-start').trigger('click');
        expect(field().element.value).toBe('Application');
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

    it('saves the selected form edition when two editions share a submission entry', async () => {
        const doc = connectedGraph();
        const type = 'form:leave';
        const businessTypes = ['1.0.0', '2.0.0'].map((version) => ({
            key: `${type}@${version}`,
            type,
            version,
            labelSnippet: '',
            label: 'Leave request',
            formSchemaId: `urn:leave:${version}`,
            formSchemaHash: '',
            formSchema: '{"type":"object","properties":{}}',
        }));
        doc.nodes[0].config = { businessType: type };
        doc.meta.formSchemaRef = businessTypes[0].formSchemaId;
        const start = { ...subflow, type: 'core:start', key: 'core:start@1.0.0' };
        const { wrapper, saveDraft } = await createWrapper(true, doc, [start], undefined, { businessTypes });
        await wrapper.get('.select-start').trigger('click');
        await wrapper.get('[data-version="2.0.0"]').trigger('click');
        await buttonWithLabel(wrapper, 'save').trigger('click');
        const saved = JSON.parse(saveDraft.mock.calls[0][2]) as ApprovalDesignGraph;
        expect(saved.meta.formSchemaRef).toBe(businessTypes[1].formSchemaId);
        wrapper.unmount();
    });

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
