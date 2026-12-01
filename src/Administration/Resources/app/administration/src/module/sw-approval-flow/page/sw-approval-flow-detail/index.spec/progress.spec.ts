/** @sw-package framework */
import { shallowMount } from '@vue/test-utils';
import { createWrapper, detail } from './create-wrapper';

describe('approval progress', () => {
    /** @characterization */
    it('shows the revision of the diagram being viewed when switching between a request and its subflow', async () => {
        const root = detail.diagrams[0];
        const subflow = { ...root, id: 'finance', meta: { ...root.meta, name: 'Finance' }, draftRevision: 7 };
        const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-progress', { sync: true }), {
            props: { diagrams: [root, subflow], steps: [] },
            global: {
                provide: { approvalDesignerService: { getNode: () => undefined } },
                mocks: { $t: (key: string, params?: { revision: number }) => params?.revision ?? key, $te: () => false },
                stubs: {
                    'mt-card': {
                        template:
                            '<section><header><slot name="headerRight"/></header><nav><slot name="tabs"/></nav><slot/></section>',
                    },
                    'mt-badge': { template: '<span><slot/></span>' },
                    'mt-tabs': {
                        props: ['items'],
                        template: `<div><button v-for="item in items" :key="item.name" :aria-label="item.label" @click="$emit('new-item-active', item.name)">{{ item.label }}</button></div>`,
                    },
                    'sw-approval-flow-canvas': { name: 'sw-approval-flow-canvas', props: ['document'], template: '<div/>' },
                },
            },
        });

        expect(wrapper.get('header').text()).toBe(String(root.draftRevision));
        await wrapper.get('nav [aria-label="2 · Finance"]').trigger('click');

        expect(wrapper.getComponent({ name: 'sw-approval-flow-canvas' }).props('document')).toEqual(subflow);
        expect(wrapper.get('header').text()).toBe('7');
    });

    /** @characterization */
    it('locates each pending task in its own published diagram, including unnamed nodes', async () => {
        const diagram = detail.diagrams[0];
        const review = diagram.nodes[0];
        const step = detail.executions[0];
        const task = { ...detail.tasks[0], status: 'pending' };
        const { wrapper, focusCanvas } = await createWrapper(
            jest.fn().mockResolvedValue({
                ...detail,
                diagrams: [
                    {
                        ...diagram,
                        nodes: [
                            { ...review, name: 'Finance review' },
                            { ...review, id: 'unnamed' },
                        ],
                    },
                    { ...diagram, id: 'subflow', nodes: [{ ...review, name: 'Manager review' }] },
                ],
                executions: [
                    step,
                    { ...step, id: 'second', diagramId: 'subflow', sequence: 3 },
                    { ...step, id: 'third', nodeId: 'unnamed', sequence: 4 },
                ],
                tasks: [task, { ...task, id: 'peer', executionId: 'second' }, { ...task, id: 'last', executionId: 'third' }],
            }),
        );

        const taskLinks = wrapper.findAll('.sw-approval-flow-detail__task-info button');
        expect(taskLinks.map((link) => link.text())).toEqual([
            'Finance review',
            'Manager review',
            'Step 4',
        ]);

        await taskLinks[1].trigger('click');
        const subflow = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(subflow.props('document')).toMatchObject({ id: 'subflow' });
        expect(subflow.props('views')).toMatchObject({ review: { title: 'Manager review' } });
        expect(subflow.props('selectedId')).toBe('review');
        expect(focusCanvas).toHaveBeenLastCalledWith('node', 'review');

        await taskLinks[2].trigger('click');
        const root = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(root.props('document')).toMatchObject({ id: diagram.id });
        expect(root.props('selectedId')).toBe('unnamed');
        expect(focusCanvas).toHaveBeenLastCalledWith('node', 'unnamed');

        await taskLinks[0].trigger('click');
        expect(root.props('selectedId')).toBe('review');
        expect(focusCanvas).toHaveBeenLastCalledWith('node', 'review');
        expect(wrapper.find('.decision-dialog').exists()).toBe(false);

        await wrapper.findAll('[data-testid="decision-approve"]')[1].trigger('click');
        expect(wrapper.getComponent({ name: 'sw-approval-flow-decision-modal' }).props()).toMatchObject({
            taskId: 'peer',
            action: 'approved',
            nodeLabel: 'Manager review',
        });
    });

    /** @characterization */
    it('keeps identically named pending reviews distinguishable in the list and confirmation', async () => {
        const diagram = detail.diagrams[0];
        const review = { ...diagram.nodes[0], name: 'Finance review' };
        const step = detail.executions[0];
        const task = { ...detail.tasks[0], status: 'pending' };
        const { wrapper } = await createWrapper(
            jest.fn().mockResolvedValue({
                ...detail,
                diagrams: [{ ...diagram, nodes: [review, { ...review, id: 'final' }] }],
                executions: [step, { ...step, id: 'second', nodeId: 'final', sequence: 3 }],
                tasks: [task, { ...task, id: 'peer', executionId: 'second' }],
            }),
        );

        const links = wrapper.findAll('.sw-approval-flow-detail__task-info button');
        expect(links.map((link) => link.text())).toEqual(['Finance review · Step 2', 'Finance review · Step 3']);
        await wrapper.findAll('[data-testid="decision-reject"]')[1].trigger('click');
        expect(wrapper.getComponent({ name: 'sw-approval-flow-decision-modal' }).props()).toMatchObject({
            taskId: 'peer',
            nodeLabel: 'Finance review · Step 3',
        });
    });

    it('draws published extension branch names and highlights the recorded connection', async () => {
        const diagram = detail.diagrams[0];
        const branches = [
            { id: 'high', label: 'Over budget' },
            { id: 'low', label: 'Within budget' },
        ];
        const route = { ...diagram.nodes[0], id: 'budget', type: 'example:budget', branches };
        const connections = branches.map(({ id }) => ({
            id: `route-${id}`,
            source: route.id,
            sourcePort: id,
            target: 'review',
            targetPort: 'in',
        }));
        const { wrapper } = await createWrapper(
            jest.fn().mockResolvedValue({
                ...detail,
                diagrams: [{ ...diagram, nodes: [...diagram.nodes, route], connections, takenConnections: ['route-low'] }],
            }),
        );

        const canvas = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(canvas.props('views')).toMatchObject({
            budget: { outputOrder: ['high', 'low'], outputLabels: { high: 'Over budget', low: 'Within budget' } },
        });
        expect(canvas.props('takenOutputs')).toEqual({ budget: ['low'] });
        expect(canvas.props('takenConnections')).toEqual(['route-low']);
    });

    it('labels only published outputs from the matching node presentation without evaluating its editor view', async () => {
        const diagram = detail.diagrams[0];
        const route = {
            ...diagram.nodes[0],
            id: 'route',
            type: 'example:route',
            ports: [
                { id: 'in', direction: 'input' },
                { id: 'below', direction: 'output' },
                { id: 'above', direction: 'output' },
            ],
        };
        const editorView = jest.fn();
        const getNode = jest.fn().mockReturnValue({
            view: editorView,
            outputLabelSnippets: { below: 'example.below', above: 'example.above', removed: 'example.removed' },
        });
        const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-progress', { sync: true }), {
            props: { diagrams: [{ ...diagram, nodes: [route] }], steps: [] },
            global: {
                provide: { approvalDesignerService: { getNode } },
                mocks: {
                    $te: (key: string) => key === 'example.below',
                    $t: (key: string) => (key === 'example.below' ? '低于阈值' : key),
                },
                stubs: {
                    'mt-card': { template: '<section><slot/></section>' },
                    'sw-approval-flow-canvas': { name: 'sw-approval-flow-canvas', props: ['views'], template: '<div/>' },
                },
            },
        });

        expect(getNode).toHaveBeenCalledWith('example:route@1.0.0');
        expect(editorView).not.toHaveBeenCalled();
        expect(wrapper.getComponent({ name: 'sw-approval-flow-canvas' }).props('views')).toMatchObject({
            route: {
                outputOrder: ['below', 'above'],
                outputLabels: { below: '低于阈值', above: 'above' },
            },
        });
        wrapper.unmount();
    });

    /** @characterization */
    it('opens the exact visit from a task or decision and all visits from the canvas', async () => {
        const review = detail.executions[0];
        const load = jest.fn().mockResolvedValue({
            ...detail,
            decisions: [{ ...detail.decisions[0], assigneeId: 'author' }],
            executions: [
                { ...review, id: 'previous', sequence: 1, status: 'completed', outcome: 'approved' },
                review,
            ],
            tasks: [
                { ...detail.tasks[0], executionId: 'previous', assigneeId: 'author' },
                { ...detail.tasks[0], id: 'next-task', status: 'pending' },
            ],
        });
        const { wrapper } = await createWrapper(load);
        const canvas = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(canvas.props('document')).toEqual(detail.diagrams[0]);
        expect(canvas.props('progress')).toEqual({ review: 'current' });
        expect(canvas.text()).toContain('Li');
        expect(canvas.text()).not.toContain('Alice');
        await wrapper.get('.sw-approval-flow-detail__decisions button').trigger('click');
        expect(wrapper.findAll('.sw-approval-flow-progress__visits li').map((row) => row.text())).toEqual([
            expect.stringContaining('Alice'),
        ]);
        expect(canvas.props('progress')).toEqual({ review: 'current' });

        await wrapper.get('.sw-approval-flow-detail__task-info button').trigger('click');
        expect(wrapper.findAll('.sw-approval-flow-progress__visits li').map((row) => row.text())).toEqual([
            expect.stringContaining('Li'),
        ]);

        await canvas.trigger('click');
        const visits = wrapper.findAll('.sw-approval-flow-progress__visits li');
        expect(visits[0].text()).toContain('Alice');
        expect(visits[1].text()).toContain('Li');
    });

    it('highlights both parallel reviews while their join waits for the branches', async () => {
        const review = detail.executions[0];
        const { wrapper } = await createWrapper(
            jest.fn().mockResolvedValue({
                ...detail,
                executions: [
                    { ...review, id: 'finance', nodeId: 'finance' },
                    { ...review, id: 'risk', nodeId: 'risk' },
                    { ...review, id: 'join', nodeId: 'join', status: 'awaiting_signal' },
                ],
            }),
        );

        const canvas = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(canvas.props('progress')).toEqual({ finance: 'current', risk: 'current', join: 'awaiting_signal' });
    });

    it('shows who returned a step and keeps the other cancelled tasks separate', async () => {
        const { wrapper } = await createWrapper(
            jest.fn().mockResolvedValue({
                ...detail,
                executions: [{ ...detail.executions[0], status: 'cancelled' }],
                tasks: [
                    { ...detail.tasks[0], status: 'cancelled' },
                    { ...detail.tasks[0], id: 'peer-task', assigneeId: 'author', status: 'cancelled' },
                ],
                decisions: [],
                returns: [
                    {
                        taskId: 'task',
                        targetExecutionId: 'earlier',
                        reason: 'Check the payee.',
                        returnedAt: null,
                        aggregateVersion: 4,
                    },
                ],
            }),
        );

        const canvas = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(canvas.text()).toContain('Li');
        expect(canvas.text()).not.toContain('Alice');
        await canvas.trigger('click');
        const reviewers = wrapper.findAll('.sw-approval-flow-progress__visits li span');
        expect(reviewers.map((row) => row.text())).toEqual([
            'Li · sw-approval-flow.detail.returned',
            'Alice · sw-approval-flow.taskStatus.cancelled',
        ]);
    });

    it('shows the reviewer who approved a transferred task and keeps its previous owner in the visit history', async () => {
        const { wrapper } = await createWrapper(
            jest.fn().mockResolvedValue({
                ...detail,
                executions: [{ ...detail.executions[0], status: 'completed', outcome: 'approved' }],
                tasks: [
                    { ...detail.tasks[0], id: 'original', assigneeId: 'author', status: 'cancelled' },
                    detail.tasks[0],
                ],
                transfers: [
                    {
                        taskId: 'original',
                        replacementTaskId: 'task',
                        reason: 'Please review.',
                        transferredAt: null,
                        aggregateVersion: 2,
                    },
                ],
            }),
        );

        const canvas = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(canvas.text()).toContain('Li');
        expect(canvas.text()).not.toContain('Alice');
        await canvas.trigger('click');
        expect(wrapper.get('.sw-approval-flow-progress__visits').text()).toContain(
            'Alice · sw-approval-flow.detail.transferred',
        );
    });
});
