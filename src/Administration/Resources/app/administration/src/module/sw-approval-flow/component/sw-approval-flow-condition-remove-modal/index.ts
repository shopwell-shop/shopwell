/** @sw-package framework */
import type { PropType } from 'vue';
import type { CanvasEditorContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../../service/approval-flow-design.api.service';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import { branchRemovalScope, REMOVE_CONDITION_BRANCH } from '../../designer/approval-condition-branch-removal';
import template from './sw-approval-flow-condition-remove-modal.html.twig';
import './sw-approval-flow-condition-remove-modal.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-condition-remove-modal',
    template,
    inheritAttrs: false,
    inject: ['approvalDesignerService'],

    props: {
        graph: { type: Object as PropType<ApprovalDesignGraph>, required: true },
        context: { type: Object as PropType<CanvasEditorContext<ApprovalDesignGraph>>, required: true },
        nodeViews: { type: Object as PropType<Record<string, ApprovalNodeView>>, required: true },
        conditionId: { type: String, required: true },
        branchId: { type: String, required: true },
    },

    computed: {
        target() {
            return { conditionId: this.conditionId, branchId: this.branchId };
        },
        branchLabel() {
            return this.nodeViews[this.conditionId]?.outputLabels?.[this.branchId];
        },
        groups() {
            const { removed, retained } = branchRemovalScope(this.graph, this.target, this.approvalDesignerService);
            return [
                {
                    title: 'sw-approval-flow.condition.nodesToRemove',
                    variant: 'critical',
                    icon: 'regular-trash',
                    ids: [...removed],
                },
                {
                    title: 'sw-approval-flow.condition.nodesToKeep',
                    variant: 'neutral',
                    icon: 'regular-lock',
                    ids: [...retained],
                },
            ];
        },
    },

    methods: {
        close(): void {
            this.context.ui.closeDialog();
        },
        confirm(): void {
            if (this.context.commands.execute(REMOVE_CONDITION_BRANCH, this.target)) {
                this.close();
            }
        },
    },
});
