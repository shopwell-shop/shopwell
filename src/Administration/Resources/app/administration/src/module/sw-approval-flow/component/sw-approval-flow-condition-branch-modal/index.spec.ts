/** @sw-package framework */
import { shallowMount } from '@vue/test-utils';
import type { ApprovalNodeDescriptor } from '../../approval-flow-design.types';
import { ADD_CONDITION_BRANCH, APPLY_CONDITION_BRANCH } from '../../designer/approval-condition-branch';
import { registerConditionNode } from '../../designer/approval-condition.extension';
import ApprovalDesignerService from '../../designer/approval-designer.service';
import { connectedGraph, subflow } from '../../page/sw-approval-flow-designer/index.spec/fixtures';

const legalReview = {
    ...subflow,
    type: 'legal:review',
    version: '2.0.0',
    key: 'legal:review@2.0.0',
    labelSnippet: 'legal.review',
    ports: { request: 'input', decision: 'output' },
} satisfies ApprovalNodeDescriptor;

const condition = {
    ...subflow,
    type: 'core:condition',
    key: 'core:condition@1.0.0',
    allowedEffects: ['advance'],
    ports: { in: 'input', fallback: 'output' },
    outputPortsFrom: 'branches',
} satisfies ApprovalNodeDescriptor;

const end = {
    ...subflow,
    type: 'core:end',
    key: 'core:end@1.0.0',
    allowedEffects: ['complete'],
    ports: { in: 'input' },
} satisfies ApprovalNodeDescriptor;

async function openDialog(steps: ApprovalNodeDescriptor[]) {
    const designer = new ApprovalDesignerService();
    registerConditionNode(designer);
    const oldVersion = { ...legalReview, version: '1.0.0', key: 'legal:review@1.0.0' };
    for (const step of [legalReview, oldVersion]) {
        designer.registerNode(step.key, {
            settingsComponent: 'legal-review-settings',
            initialConfiguration: () => ({ queue: 'new cases' }),
            branchConfiguration: { condition: () => ({ queue: 'sibling cases' }) },
        });
    }
    const graph = connectedGraph();
    const gate = designer.createNode(condition, { x: 0, y: 0 });
    graph.nodes = [gate, designer.createNode(end, { x: 0, y: 152 })];
    const target = graph.nodes[1];
    target.ports[0].cardinality = 'many';
    graph.connections = gate.ports
        .filter(({ direction }) => direction === 'output')
        .map(({ id }) => ({
            ...graph.connections[0],
            id,
            source: gate.id,
            sourcePort: id,
            target: target.id,
        }));

    const nodeTypes = [condition, end, ...steps];
    const session = designer.createSession(graph, {}, nodeTypes);
    session.runAction(ADD_CONDITION_BRANCH, { nodeId: gate.id });
    const { branchId } = session.activeDialog!.props;
    const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-condition-branch-modal', { sync: true }), {
        props: { context: session.context, conditionId: gate.id, branchId, nodeTypes, nodeViews: {} },
        global: {
            provide: { approvalDesignerService: designer },
            stubs: {
                'mt-modal-root': { template: '<div><slot /></div>' },
                'mt-modal': { template: '<section><slot /><slot name="footer" /></section>' },
                'mt-text-field': { template: '<input @input="$emit(\'update:modelValue\', $event.target.value)" />' },
                'mt-radio-group-root': { template: '<div><slot /></div>' },
                'mt-radio-group-item': true,
                'mt-select': {
                    props: ['modelValue', 'options', 'label'],
                    template: `<select :aria-label="label" :value="modelValue" @change="$emit('update:modelValue', $event.target.value)">
                        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>`,
                },
                'mt-button': { template: '<button><slot /></button>' },
            },
        },
    });
    return { wrapper, session, graph, gate, branchId, target };
}

describe('adding a step through the condition branch dialog', () => {
    /** @characterization */
    it('connects the selected version using its own defaults and ports and undoes the entire branch', async () => {
        const previous = { ...legalReview, version: '1.0.0', key: 'legal:review@1.0.0' };
        const unavailable = { ...legalReview, version: '3.0.0', key: 'legal:review@3.0.0' };
        const { wrapper, session, graph, gate, branchId, target } = await openDialog([previous, legalReview, unavailable]);
        await wrapper.get('input').setValue('Legal review');
        const confirm = wrapper.get('button[variant="primary"]');
        expect(confirm.attributes('disabled')).toBeDefined();
        const picker = wrapper.get('select[aria-label="sw-approval-flow.designer.nodeType"]');
        expect(picker.findAll('option').map((option) => option.text())).toEqual([
            expect.stringContaining('v1.0.0'),
            expect.stringContaining('v2.0.0'),
        ]);
        expect(
            session.execute(APPLY_CONDITION_BRANCH, {
                conditionId: gate.id,
                branchId,
                label: 'Unknown version',
                stepType: unavailable.key,
                destination: { target: target.id, targetPort: 'in' },
            }),
        ).toBe(false);

        await picker.setValue(legalReview.key);
        await confirm.trigger('click');
        const draft = session.getState().document;
        const step = draft.nodes.find((node) => node.type === legalReview.type)!;
        expect(step).toMatchObject({ typeVersion: '2.0.0', config: { queue: 'new cases' } });
        expect(draft.connections).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ source: gate.id, sourcePort: branchId, target: step.id, targetPort: 'request' }),
                expect.objectContaining({ source: step.id, sourcePort: 'decision', target: target.id }),
            ]),
        );
        expect(session.activeDialog).toBeNull();
        session.undo();
        expect(session.getState().document).toEqual(graph);
        wrapper.unmount();
        session.dispose();
    });

    /** @characterization */
    it.each([true, false])('needs no type selection when a single eligible step is available: %s', async (available) => {
        const { wrapper, session, graph, target } = await openDialog(available ? [legalReview] : []);
        expect(wrapper.find('select[aria-label="sw-approval-flow.designer.nodeType"]').exists()).toBe(false);
        await wrapper.get('input').setValue('Another route');
        await wrapper.get('button[variant="primary"]').trigger('click');
        expect(session.activeDialog).toBeNull();
        const draft = session.getState().document;
        expect(draft.nodes).toHaveLength(graph.nodes.length + Number(available));
        expect(draft.connections.at(-1)?.target).toBe(target.id);
        wrapper.unmount();
        session.dispose();
    });
});
