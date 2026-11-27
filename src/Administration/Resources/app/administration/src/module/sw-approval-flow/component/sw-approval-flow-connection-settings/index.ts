/** @sw-package framework */
import type { PropType } from 'vue';
import type { CanvasEditorContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../../service/approval-flow-design.api.service';
import type { ApprovalDesignConnection } from '../../designer/approval-editor-session';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import { destinationOptions } from '../../designer/approval-connection-targets';
import { RECONNECT, reconnectTargets } from '../../designer/approval-reconnect.extension';
import template from './sw-approval-flow-connection-settings.html.twig';
import './sw-approval-flow-connection-settings.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: ['approvalDesignerService'],
    props: {
        graph: { type: Object as PropType<ApprovalDesignGraph>, required: true },
        edge: { type: Object as PropType<ApprovalDesignConnection>, required: true },
        views: { type: Object as PropType<Record<string, ApprovalNodeView>>, required: true },
        context: { type: Object as PropType<CanvasEditorContext<ApprovalDesignGraph>>, required: true },
        readOnly: { type: Boolean, default: false },
    },
    computed: {
        source() {
            return this.views[this.edge.source];
        },
        sourceLabel(): string {
            return (
                this.source?.outputLabels?.[this.edge.sourcePort] ||
                this.source?.summary ||
                this.source?.title ||
                this.edge.source
            );
        },
        options() {
            const alternatives = this.readOnly ? [] : reconnectTargets(this.graph, this.edge, this.approvalDesignerService);
            return destinationOptions(this.graph, [this.edge, ...alternatives], this.views, this.edge.source);
        },
    },
    methods: {
        changeDestination(value: string): void {
            const destination = this.options.find((option) => option.value === value);
            if (destination) {
                this.context.commands.execute(RECONNECT, {
                    connectionId: this.edge.id,
                    target: destination.target,
                    targetPort: destination.targetPort,
                });
            }
        },
    },
});
