/** @sw-package framework */
import { createWrapper, detail } from './create-wrapper';

describe('approval progress', () => {
    it('keeps repeated visits and their reviewers separate and highlights only live work', async () => {
        const review = detail.executions[0];
        const load = jest.fn().mockResolvedValue({
            ...detail,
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
