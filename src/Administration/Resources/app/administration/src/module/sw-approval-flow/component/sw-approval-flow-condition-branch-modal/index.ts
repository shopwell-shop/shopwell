/** @sw-package framework */
import type { PropType } from 'vue';
import type { CanvasEditorContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph, ApprovalNodeDescriptor } from '../../approval-flow-design.types';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import {
    APPLY_CONDITION_BRANCH,
    conditionBranchRoutes,
    conditionBranchSteps,
} from '../../designer/approval-condition-branch';
import { destinationOptions } from '../../designer/approval-connection-targets';
import template from './sw-approval-flow-condition-branch-modal.html.twig';
import './sw-approval-flow-condition-branch-modal.scss';

type RouteMode = 'review' | 'existing';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-condition-branch-modal',
    template,
    inject: ['approvalDesignerService'],
    props: {
        context: { type: Object as PropType<CanvasEditorContext<ApprovalDesignGraph>>, required: true },
        conditionId: { type: String, required: true },
        branchId: { type: String, required: true },
        nodeTypes: { type: Array as PropType<ApprovalNodeDescriptor[]>, required: true },
        nodeViews: { type: Object as PropType<Record<string, ApprovalNodeView>>, required: true },
    },
    data() {
        return {
            label: '',
            beforeOutput: 'fallback',
            mode: 'review' as RouteMode,
            stepType: null as string | null,
            destination: null as string | null,
        };
    },
    computed: {
        graph(): ApprovalDesignGraph {
            return this.context.getState().document;
        },
        stepOptions() {
            const steps = conditionBranchSteps(this.graph, this.nodeTypes, this.approvalDesignerService);
            return steps.map(({ descriptor: { key, type, version, labelSnippet } }) => {
                const label = this.$te(labelSnippet) ? this.$t(labelSnippet) : type;
                const versioned = steps.some(({ descriptor }) => descriptor.type === type && descriptor.key !== key);
                return { value: key, label: versioned ? `${label} · v${version}` : label };
            });
        },
        priorityOptions() {
            const view = this.nodeViews[this.conditionId];
            return (view?.outputOrder ?? []).map((port) => ({
                value: port,
                label:
                    port === 'fallback'
                        ? this.$t('sw-approval-flow.condition.matchLast')
                        : this.$t('sw-approval-flow.condition.matchBefore', { branch: view.outputLabels?.[port] ?? port }),
            }));
        },
        modeOptions() {
            return [
                {
                    value: 'review',
                    label: this.$t('sw-approval-flow.condition.newReview'),
                    disabled: !this.stepOptions.length,
                },
                {
                    value: 'existing',
                    label: this.$t('sw-approval-flow.condition.linkExisting'),
                    disabled: this.targets.length === 0,
                },
            ];
        },
        routes() {
            return conditionBranchRoutes(
                this.graph,
                { conditionId: this.conditionId, branchId: this.branchId },
                this.nodeTypes,
                this.approvalDesignerService,
            );
        },
        targets() {
            return destinationOptions(this.graph, this.routes.targets, this.nodeViews, this.conditionId);
        },
        canConfirm(): boolean {
            if (!this.label.trim()) {
                return false;
            }
            if (this.mode === 'existing') {
                return !!this.selectedTarget;
            }
            return (
                this.stepOptions.some(({ value }) => value === this.stepType) &&
                (!!this.selectedTarget || !this.targets.length)
            );
        },
        selectedTarget() {
            return this.targets.find(({ value }) => value === this.destination);
        },
    },
    created() {
        if (this.stepOptions.length === 1) {
            this.stepType = this.stepOptions[0].value;
        }
        this.selectMode(this.stepOptions.length ? 'review' : 'existing');
    },
    methods: {
        selectMode(mode: RouteMode): void {
            this.mode = mode;
            const continuation = mode === 'review' ? this.routes.continuation : undefined;
            const preferred = this.targets.find(
                ({ target, targetPort }) => continuation?.target === target && continuation.targetPort === targetPort,
            );
            this.destination =
                preferred?.value ?? (mode === 'existing' && this.targets.length === 1 ? this.targets[0].value : null);
        },
        close(): void {
            this.context.ui.closeDialog();
        },
        confirm(): void {
            const target = this.selectedTarget;
            if (!this.canConfirm) {
                return;
            }
            if (
                this.context.commands.execute(APPLY_CONDITION_BRANCH, {
                    conditionId: this.conditionId,
                    branchId: this.branchId,
                    label: this.label.trim(),
                    beforeBranchId: this.beforeOutput === 'fallback' ? undefined : this.beforeOutput,
                    destination: target && { target: target.target, targetPort: target.targetPort },
                    stepType: this.mode === 'review' ? this.stepType : undefined,
                })
            ) {
                this.close();
            }
        },
    },
});
