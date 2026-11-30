/** @sw-package framework */
import type { CanvasExtension } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../approval-flow-design.types';

/** @private */
export const SET_NODE_NAME = 'approval:set-node-name';

/** @private */
export const approvalNodeNameExtension: CanvasExtension<ApprovalDesignGraph> = {
    name: 'approval:node-name',
    setup({ commands, ui }) {
        commands.register({
            name: SET_NODE_NAME,
            execute(document, payload) {
                const { id, name } = payload as { id: string; name: string };
                const node = document.nodes.find((item) => item.id === id);
                if (!node) {
                    return document;
                }

                if (name.trim()) {
                    node.name = name;
                } else {
                    delete node.name;
                }

                return document;
            },
        });

        ui.registerComponent({
            name: 'approval:node-name',
            position: 'panel',
            component: 'sw-approval-flow-node-name',
            when: (_, target) => target.nodeId !== undefined,
        });
    },
};
