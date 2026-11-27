/** @sw-package framework */
import type { PropType } from 'vue';
import type { CanvasEditorContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph, ApprovalNodeDescriptor } from '../../service/approval-flow-design.api.service';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import { APPLY_CONDITION_BRANCH, conditionBranchRoutes } from '../../designer/approval-condition-branch';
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
        return { label: '', beforeOutput: 'fallback', mode: 'review' as RouteMode, destination: null as string | null };
    },
    computed: {
        graph(): ApprovalDesignGraph {
            return this.context.getState().document;
        },
        reviewType(): ApprovalNodeDescriptor | undefined {
            return this.nodeTypes.find((descriptor) => descriptor.key === 'core:approval@1.0.0');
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
                { value: 'review', label: this.$t('sw-approval-flow.condition.newReview'), disabled: !this.reviewType },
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
            const graph = this.graph;
            const branchLabels = this.nodeViews[this.conditionId]?.outputLabels;
            const options = this.routes.targets.flatMap((endpoint) => {
                const node = graph.nodes.find(({ id }) => id === endpoint.target);
                if (!node) {
                    return [];
                }
                const view = this.nodeViews[node.id];
                const branch = graph.connections.find((edge) => edge.source === this.conditionId && edge.target === node.id);
                const label = [view?.title ?? node.type, branch && branchLabels?.[branch.sourcePort], view?.summary];
                if (node.ports.filter((port) => port.direction === 'input').length > 1) {
                    label.push(endpoint.targetPort);
                }
                return {
                    ...endpoint,
                    value: JSON.stringify([node.id, endpoint.targetPort]),
                    label: label.filter(Boolean).join(' · '),
                };
            });
            return options.map((option) =>
                options.some((other) => other !== option && other.label === option.label)
                    ? { ...option, label: `${option.label} · ${option.target}` }
                    : option,
            );
        },
        canConfirm(): boolean {
            return (
                !!this.label.trim() &&
                (!!this.selectedTarget || (this.mode === 'review' && !!this.reviewType && !this.targets.length))
            );
        },
        selectedTarget() {
            return this.targets.find(({ value }) => value === this.destination);
        },
    },
    created() {
        this.selectMode(this.reviewType ? 'review' : 'existing');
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
            const review =
                this.mode === 'review' && this.reviewType
                    ? this.approvalDesignerService.createNode(this.reviewType, { x: 0, y: 0 })
                    : undefined;
            if (
                this.context.commands.execute(APPLY_CONDITION_BRANCH, {
                    conditionId: this.conditionId,
                    branchId: this.branchId,
                    label: this.label.trim(),
                    beforeBranchId: this.beforeOutput === 'fallback' ? undefined : this.beforeOutput,
                    destination: target && { target: target.target, targetPort: target.targetPort },
                    review,
                })
            ) {
                this.close();
            }
        },
    },
});
