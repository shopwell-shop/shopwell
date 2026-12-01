/** @sw-package framework */
import { flushPromises } from '@vue/test-utils';
import { createApprovalTaskActions } from '../../../approval-task-actions';
import { createWrapper, detail } from './create-wrapper';

describe('registered approval task actions', () => {
    /**
     * @behavior
     * @see src/Core/Framework/ApprovalFlow/docs/public-surface.md
     * @seeException The task action contract specifies the built-in menu for primary and additional reviews.
     */
    it('keeps the primary menu order and opens the preliminary review dialog for the selected task', async () => {
        const primary = { ...detail.tasks[0], status: 'pending' };
        const added = { ...primary, id: 'post-review', afterTaskId: 'completed-task' };
        const { wrapper } = await createWrapper(jest.fn().mockResolvedValue({ ...detail, tasks: [primary, added] }));
        const [primaryRow, additionalRow] = wrapper.findAll('.sw-approval-flow-detail__task-actions');
        const menuItems = '[role="menuitem"]';
        expect(primaryRow.findAll(menuItems).map((item) => item.text())).toEqual([
            'sw-approval-flow.decision.return',
            'sw-approval-flow.decision.transfer',
            'sw-approval-flow.decision.addSign',
        ]);
        expect(additionalRow.findAll(menuItems).map((item) => item.text())).toEqual(['sw-approval-flow.decision.transfer']);

        await primaryRow.get('[data-testid="decision-addSign"]').trigger('click');
        expect(wrapper.getComponent({ name: 'sw-approval-flow-decision-modal' }).props()).toMatchObject({
            action: 'addSign',
            taskId: primary.id,
        });
        wrapper.unmount();
    });

    /**
     * @behavior
     * @see src/Core/Framework/ApprovalFlow/docs/public-surface.md
     * @seeException The task action contract defines visibility, modal inputs and the completion event.
     */
    it('opens the contributed dialog only on a matching task and reloads the detail on completion', async () => {
        const taskActions = createApprovalTaskActions();
        taskActions.register({
            id: 'example:consult',
            icon: 'regular-user-plus',
            labelSnippet: 'example.consult',
            modalComponent: 'example-consult-dialog',
            when: ({ businessType, nodeId, isAdditionalReview }) =>
                businessType === 'payment:transfer' && nodeId === 'review' && isAdditionalReview,
        });
        const primary = { ...detail.tasks[0], status: 'pending' };
        const added = { ...primary, id: 'additional', blockedTaskId: 'blocked' };
        const load = jest
            .fn()
            .mockResolvedValueOnce({ ...detail, tasks: [primary, added] })
            .mockResolvedValueOnce(detail);
        const { wrapper } = await createWrapper(load, true, undefined, {
            taskActions,
            stubs: {
                'example-consult-dialog': {
                    name: 'example-consult-dialog',
                    props: [
                        'taskId',
                        'instanceId',
                        'expectedVersion',
                        'nodeLabel',
                        'action',
                    ],
                    template: `<button @click="$emit('completed')">Confirm</button>`,
                },
            },
        });

        const rows = wrapper.findAll('.sw-approval-flow-detail__task-actions');
        const selector = '[data-testid="decision-example:consult"]';
        expect(rows[0].find(selector).exists()).toBe(false);
        expect(rows[1].get(selector).text()).toBe('example.consult');
        await rows[1].get(selector).trigger('click');
        const dialog = wrapper.getComponent({ name: 'example-consult-dialog' });
        expect(dialog.props()).toEqual({
            instanceId: 'instance',
            taskId: 'additional',
            expectedVersion: 3,
            nodeLabel: 'Step 2',
            action: 'example:consult',
        });
        await dialog.get('button').trigger('click');
        await flushPromises();
        expect(load).toHaveBeenCalledTimes(2);
        expect(wrapper.findComponent({ name: 'example-consult-dialog' }).exists()).toBe(false);
        expect(wrapper.find(selector).exists()).toBe(false);
        wrapper.unmount();
    });
});
