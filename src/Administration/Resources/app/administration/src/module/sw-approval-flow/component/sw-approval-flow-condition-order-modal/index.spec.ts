/** @sw-package framework */
import { shallowMount, type VueWrapper } from '@vue/test-utils';
import { ORDER_CONDITION_BRANCHES } from '../../designer/approval-condition-branch-order';

describe('conditional branch order dialog', () => {
    it('keeps pending moves across label edits and resets them when the branch list changes', async () => {
        const context = {
            commands: { canExecute: jest.fn(() => true), execute: jest.fn(() => true) },
            ui: { closeDialog: jest.fn() },
        };
        const view = {
            outputOrder: ['ordinary', 'urgent', 'fallback'],
            outputLabels: { ordinary: 'Ordinary', urgent: 'Urgent', fallback: 'Default' },
        };
        const wrapper: VueWrapper = shallowMount(
            await wrapTestComponent('sw-approval-flow-condition-order-modal', { sync: true }),
            {
                props: { context, conditionId: 'route', nodeViews: { route: view } },
                global: {
                    stubs: {
                        'mt-modal-root': { template: '<div><slot /></div>' },
                        'mt-modal': { template: '<div><slot /><footer><slot name="footer" /></footer></div>' },
                        'mt-button': { template: '<button><slot /></button>' },
                        'mt-icon': true,
                    },
                    directives: { draggable: {}, droppable: {} },
                },
            },
        );
        const labels = () => wrapper.findAll('li strong').map((label) => label.text());
        await wrapper.get('li:nth-child(2) button').trigger('click');
        expect(labels()).toEqual(['Urgent', 'Ordinary', 'Default']);
        const renamed = { ...view, outputLabels: { ...view.outputLabels, urgent: 'Priority' } };
        await wrapper.setProps({ nodeViews: { route: renamed } });
        expect(labels()).toEqual(['Priority', 'Ordinary', 'Default']);
        const expanded = {
            outputOrder: [
                'ordinary',
                'urgent',
                'special',
                'fallback',
            ],
            outputLabels: { ...renamed.outputLabels, special: 'Special' },
        };
        await wrapper.setProps({ nodeViews: { route: expanded } });
        expect(labels()).toEqual([
            'Ordinary',
            'Priority',
            'Special',
            'Default',
        ]);
        expect(wrapper.get('li:last-child').find('button').exists()).toBe(false);

        await wrapper.get('li:nth-child(3) button').trigger('click');
        expect(context.commands.execute).not.toHaveBeenCalled();
        await wrapper.get('footer button:last-child').trigger('click');
        expect(context.commands.execute).toHaveBeenCalledTimes(1);
        expect(context.commands.execute).toHaveBeenCalledWith(ORDER_CONDITION_BRANCHES, {
            conditionId: 'route',
            branchIds: ['ordinary', 'special', 'urgent'],
        });
        expect(context.ui.closeDialog).toHaveBeenCalledTimes(1);
        wrapper.unmount();
    });
});
