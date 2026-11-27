/** @sw-package framework */
import type { PropType } from 'vue';
import type { CanvasEditorContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../../service/approval-flow-design.api.service';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import { ORDER_CONDITION_BRANCHES } from '../../designer/approval-condition-branch-order';
import template from './sw-approval-flow-condition-order-modal.html.twig';
import './sw-approval-flow-condition-order-modal.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-condition-order-modal',
    template,
    inheritAttrs: false,
    props: {
        nodeViews: { type: Object as PropType<Record<string, ApprovalNodeView>>, required: true },
        context: { type: Object as PropType<CanvasEditorContext<ApprovalDesignGraph>>, required: true },
        conditionId: { type: String, required: true },
    },

    data() {
        return { branchIds: [] as string[] };
    },

    computed: {
        view(): ApprovalNodeView | undefined {
            return this.nodeViews[this.conditionId];
        },
        currentOrder(): string[] {
            return this.view?.outputOrder?.filter((id) => id !== 'fallback') ?? [];
        },
        order() {
            return { conditionId: this.conditionId, branchIds: this.branchIds };
        },
    },

    watch: {
        currentOrder: {
            immediate: true,
            handler(ids: string[], previous?: string[]) {
                if (!previous || ids.length !== previous.length || ids.some((id, index) => id !== previous[index])) {
                    this.branchIds = [...ids];
                }
            },
        },
    },

    methods: {
        move(id: string, targetId?: string): void {
            const from = this.branchIds.indexOf(id);
            const to = targetId === undefined ? -1 : this.branchIds.indexOf(targetId);
            if (from < 0 || to < 0 || from === to) {
                return;
            }
            this.branchIds.splice(from, 1);
            this.branchIds.splice(to, 0, id);
        },
        moveWithButton(id: string, targetId: string | undefined, event: MouseEvent): void {
            const button = event.currentTarget as HTMLElement;
            this.move(id, targetId);
            void this.$nextTick(() => button.focus());
        },
        close(): void {
            this.context.ui.closeDialog();
        },
        confirm(): void {
            if (this.context.commands.execute(ORDER_CONDITION_BRANCHES, this.order)) {
                this.close();
            }
        },
        canConfirm(): boolean {
            return this.context.commands.canExecute(ORDER_CONDITION_BRANCHES, this.order);
        },
    },
});
