/** @sw-package framework */
import { connectedGraph, createWrapper, subflow } from './fixtures';

describe('finding a node on the approval canvas', () => {
    it('opens a reviewed node by its stable ID in a read-only draft', async () => {
        const { wrapper, focusCanvas } = await createWrapper(false, connectedGraph(), [], undefined, { nodeId: 'approval' });
        expect(focusCanvas).toHaveBeenCalledWith('node', 'approval');
        wrapper.unmount();
    });

    it.each([true, false])('locates a registered node by its rendered name with edit access %s', async (canEdit) => {
        const graph = connectedGraph();
        const type = { ...subflow, key: 'example:review@1.0.0', type: 'example:review' };
        graph.nodes[1].type = type.type;
        graph.nodes.push({ ...graph.nodes[1], id: 'other-review', position: { x: 0, y: 0 } });
        const { wrapper, focusCanvas, saveDraft } = await createWrapper(
            canEdit,
            graph,
            [
                { ...type, presentation: { view: () => ({ title: 'Finance review', icon: 'regular-wallet' }) } },
            ],
            undefined,
            {
                stubs: {
                    'sw-approval-flow-node-picker': await wrapTestComponent('sw-approval-flow-node-picker', { sync: true }),
                    'mt-search': {
                        props: ['size', 'modelValue'],
                        template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
                    },
                },
            },
        );
        const find = wrapper.get('button[aria-label="sw-approval-flow.designer.findNode"]');
        await find.trigger('click');
        const search = wrapper.get('input');
        await search.setValue('unknown');
        expect(wrapper.get('[role="status"]').text()).toBe('sw-approval-flow.designer.noMatchingNodes');
        await search.trigger('keydown.enter');
        expect(focusCanvas).not.toHaveBeenCalled();
        await search.setValue('  FINANCE  ');
        expect(wrapper.findAll('[data-node-option]').map((button) => button.text())).toEqual([
            'Finance review · 1/2',
            'Finance review · 2/2',
        ]);
        await search.trigger('keydown.enter');
        expect(focusCanvas).toHaveBeenCalledWith('node', 'other-review');
        expect(wrapper.find('input').exists()).toBe(false);
        expect(wrapper.get('.sw-approval-flow-designer__settings-header h3').text()).toBe('Finance review');
        await find.trigger('click');
        await wrapper.get('[data-node-option="approval"]').trigger('click');
        expect(focusCanvas).toHaveBeenLastCalledWith('node', 'approval');
        expect(saveDraft).not.toHaveBeenCalled();
        expect(wrapper.find('button[aria-label="sw-approval-flow.designer.undo"]:enabled').exists()).toBe(false);
        wrapper.unmount();
    });
});
