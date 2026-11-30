/** @sw-package framework */
import type { PropType } from 'vue';
import type { CanvasEditorContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../../approval-flow-design.types';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import { destinationOptions, type ApprovalDestination } from '../../designer/approval-connection-targets';
import { RECONNECT, reconnectTargets } from '../../designer/approval-reconnect.extension';
import template from './sw-approval-flow-destination-modal.html.twig';
import './sw-approval-flow-destination-modal.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inheritAttrs: false,
    inject: ['approvalDesignerService'],
    props: {
        connectionId: { type: String, required: true },
        context: { type: Object as PropType<CanvasEditorContext<ApprovalDesignGraph>>, required: true },
        graph: { type: Object as PropType<ApprovalDesignGraph>, required: true },
        nodeViews: { type: Object as PropType<Record<string, ApprovalNodeView>>, required: true },
    },
    data() {
        return { searchTerm: '' };
    },
    computed: {
        edge() {
            return this.graph.connections.find(({ id }) => id === this.connectionId);
        },
        currentRoute() {
            if (!this.edge) {
                return '';
            }

            const { source, sourcePort, target } = this.edge;
            const start = this.nodeViews[source];
            return [
                start?.outputLabels?.[sourcePort] || start?.title || source,
                this.nodeViews[target]?.title || target,
            ].join(' → ');
        },
        options() {
            if (!this.edge) {
                return [];
            }

            const targets = reconnectTargets(this.graph, this.edge, this.approvalDesignerService);
            return destinationOptions(this.graph, targets, this.nodeViews, this.edge.source);
        },
        filteredOptions() {
            const term = this.searchTerm.trim().toLocaleLowerCase();
            return this.options.filter(({ label }) => label.toLocaleLowerCase().includes(term));
        },
    },
    watch: {
        'options.length'(count: number) {
            if (!count) {
                this.close();
            }
        },
    },
    methods: {
        close(): void {
            this.context.ui.closeDialog();
        },
        choose({ target, targetPort }: ApprovalDestination): void {
            if (this.context.commands.execute(RECONNECT, { connectionId: this.connectionId, target, targetPort })) {
                this.close();
            }
        },
    },
});
