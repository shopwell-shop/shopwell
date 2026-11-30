/** @sw-package framework */
import type { PropType } from 'vue';
import type { CanvasEditorContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../../approval-flow-design.types';
import { SET_NODE_NAME } from '../../designer/approval-node-name.extension';
import template from './sw-approval-flow-node-name.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    props: {
        context: { type: Object as PropType<CanvasEditorContext<ApprovalDesignGraph>>, required: true },
    },
    computed: {
        state() {
            return this.context.getState();
        },
        node() {
            return this.state.document.nodes.find(({ id }) => id === this.state.selection.nodeId);
        },
    },
    methods: {
        setName(id: string, name: string | null): void {
            this.context.commands.execute(SET_NODE_NAME, { id, name: name ?? '' });
        },
    },
});
