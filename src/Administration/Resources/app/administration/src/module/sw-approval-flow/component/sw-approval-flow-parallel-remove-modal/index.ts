/** @sw-package framework */
import type { PropType } from 'vue';
import type { CanvasEditorContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../../service/approval-flow-design.api.service';
import { COLLAPSE_PARALLEL_COMMAND } from '../../designer/approval-parallel.extension';
import template from './sw-approval-flow-parallel-remove-modal.html.twig';
import './sw-approval-flow-parallel-remove-modal.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-parallel-remove-modal',
    template,
    inheritAttrs: false,

    props: {
        context: {
            type: Object as PropType<CanvasEditorContext<ApprovalDesignGraph>>,
            required: true,
        },
        splitId: { type: String, required: true },
        branches: {
            type: Array as PropType<{ port: string; nodeCount: number }[]>,
            required: true,
        },
    },

    data() {
        return { retainedPort: null as string | null };
    },

    computed: {
        branchOptions() {
            return this.branches.map(({ port, nodeCount }) => ({
                value: port,
                label: this.$t(`sw-approval-flow.designer.parallelBranch.${port}`, { count: nodeCount }),
            }));
        },
    },

    methods: {
        close(): void {
            this.context.ui.closeDialog();
        },

        confirm(): void {
            if (!this.retainedPort) {
                return;
            }

            if (
                this.context.commands.execute(COLLAPSE_PARALLEL_COMMAND, { splitId: this.splitId, port: this.retainedPort })
            ) {
                this.close();
            }
        },
    },
});
