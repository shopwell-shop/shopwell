/** @sw-package framework */
import { shallowMount } from '@vue/test-utils';
import ApprovalDesignerService from '../../designer/approval-designer.service';
import { registerApprovalReconnect } from '../../designer/approval-reconnect.extension';
import { connectedGraph } from '../../page/sw-approval-flow-designer/index.spec/fixtures';

describe('approval destination picker', () => {
    it('filters reachable inputs, changes the specified line and restores it in one undo', async () => {
        const graph = connectedGraph();
        const original = graph.nodes[1];
        const alternative = {
            ...original,
            id: 'director',
            ports: ['finance', 'legal'].map((id) => ({ ...original.ports[0], id })),
        };
        graph.nodes.push(alternative, ...Array.from({ length: 5 }, (_, index) => ({ ...original, id: 'review-' + index })));
        const designer = new ApprovalDesignerService();
        registerApprovalReconnect(designer);
        const session = designer.createSession(graph, {});
        session.runAction('approval:change-destination', { connectionId: 'line' });
        const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-destination-modal', { sync: true }), {
            props: {
                graph,
                connectionId: 'line',
                context: session.context,
                nodeViews: { start: { title: 'Start' }, approval: { title: 'Department' }, director: { title: 'Director' } },
            },
            global: {
                provide: { approvalDesignerService: designer },
                stubs: {
                    'mt-modal-root': { template: '<div><slot /></div>' },
                    'mt-modal': { props: ['subtitle'], template: '<div>{{ subtitle }}<slot /><slot name="footer" /></div>' },
                    'mt-search': {
                        props: ['size'],
                        template: '<input @input="$emit(\'update:modelValue\', $event.target.value)" />',
                    },
                    'mt-button': { template: '<button><slot /></button>' },
                    'mt-icon': true,
                },
            },
        });
        expect(wrapper.text()).toContain('Start → Department');
        const choices = () => wrapper.findAll('.sw-approval-flow-destination-modal__option');
        expect(choices()).toHaveLength(7);
        await wrapper.get('input').setValue('unknown');
        expect(choices()).toHaveLength(0);
        expect(wrapper.find('[role="status"]').exists()).toBe(true);
        await wrapper.get('input').setValue('DIRECTOR');
        expect(choices().map((button) => button.text())).toEqual(['Director · finance', 'Director · legal']);
        await choices()[1].trigger('click');
        expect(session.getState().document.connections).toEqual([
            { ...graph.connections[0], target: 'director', targetPort: 'legal' },
        ]);
        expect(session.activeDialog).toBeNull();
        session.undo();
        expect(session.getState().document).toEqual(graph);
        wrapper.unmount();
        session.dispose();
    });
});
