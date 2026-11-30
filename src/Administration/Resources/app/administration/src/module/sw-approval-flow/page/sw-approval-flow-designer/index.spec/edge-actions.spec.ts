/** @sw-package framework */
import type { CanvasExtension } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../../../approval-flow-design.types';
import { connectedGraph, createWrapper } from './fixtures';

describe('approval connection actions', () => {
    it('runs a contribution on the chosen connection and preserves delete and undo', async () => {
        const inspect = jest.fn();
        const extension: CanvasExtension<ApprovalDesignGraph> = {
            name: 'example:connection-tools',
            setup({ commands, ui }) {
                commands.register({
                    name: 'example:inspect',
                    mutatesDocument: false,
                    execute(document, target) {
                        inspect(target);
                        return document;
                    },
                });
                ui.registerAction({
                    name: 'example:inspect',
                    position: 'edge-menu',
                    labelKey: 'example.inspect',
                    command: 'example:inspect',
                    when: (_state, target) => target.connectionId === 'second',
                });
            },
        };
        const graph = connectedGraph();
        graph.nodes.push({ ...graph.nodes[1], id: 'second-review' });
        graph.connections.push({ ...graph.connections[0], id: 'second', target: 'second-review' });
        const { wrapper } = await createWrapper(true, graph, [], extension);
        const menu = '.sw-approval-flow-designer__canvas-menu button';
        await wrapper.get('[data-edge-actions="line"]').trigger('click');
        expect(wrapper.findAll(menu).map((button) => button.text())).toEqual(['sw-approval-flow.designer.removeConnection']);
        await wrapper.get('[data-edge-actions="second"]').trigger('click');
        expect(wrapper.findAll(menu).map((button) => button.text())).toEqual([
            'example.inspect',
            'sw-approval-flow.designer.removeConnection',
        ]);
        await wrapper.findAll(menu)[0].trigger('click');
        expect(inspect).toHaveBeenCalledWith({ connectionId: 'second' });
        expect(wrapper.find(menu).exists()).toBe(false);

        await wrapper.get('[data-edge-actions="second"]').trigger('click');
        await wrapper.findAll(menu)[1].trigger('click');
        expect(wrapper.find('[data-edge-actions="second"]').exists()).toBe(false);
        expect(wrapper.find('[data-edge-actions="line"]').exists()).toBe(true);
        await wrapper.get('button[aria-label="sw-approval-flow.designer.undo"]').trigger('click');
        expect(wrapper.find('[data-edge-actions="second"]').exists()).toBe(true);
    });

    it('omits unavailable editing actions for a viewer', async () => {
        const { wrapper } = await createWrapper(false, connectedGraph());
        expect(wrapper.find('[data-edge-actions]').exists()).toBe(false);
    });
});
