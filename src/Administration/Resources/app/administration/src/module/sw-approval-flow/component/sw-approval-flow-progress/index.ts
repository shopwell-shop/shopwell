/** @sw-package framework */
import type { PropType } from 'vue';
import type { ApprovalCanvasControls } from '../sw-approval-flow-canvas';
import { baseNodeView, type ApprovalNodeView } from '../../designer/approval-designer.service';
import type { ApprovalDetail, ApprovalDiagram } from '../../approval-flow.types';
import template from './sw-approval-flow-progress.html.twig';
import './sw-approval-flow-progress.scss';

type ProgressStep = ApprovalDetail['executions'][number] & {
    statusLabel: string;
    current: boolean;
    tasks: { id: string; name: string; status: string; statusLabel: string; dueAt: string | null }[];
};

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: ['approvalDesignerService'],
    props: {
        diagrams: { type: Array as PropType<ApprovalDiagram[]>, required: true },
        steps: { type: Array as PropType<ProgressStep[]>, required: true },
    },
    data() {
        return {
            diagramId: null as string | null,
            selectedNode: null as string | null,
            selectedExecutionId: null as string | null,
        };
    },
    computed: {
        diagram() {
            const active = this.steps.find((step) => step.current && step.tasks.some((task) => task.status === 'pending'));
            return this.diagrams.find(({ id }) => id === (this.diagramId ?? active?.diagramId)) ?? this.diagrams[0];
        },
        visits() {
            const visits = new Map<string, ProgressStep[]>();
            for (const step of this.steps) {
                if (step.diagramId === this.diagram?.id) {
                    const group = visits.get(step.nodeId) ?? [];
                    group.push(step);
                    visits.set(step.nodeId, group);
                }
            }
            return visits;
        },
        selectedVisits(): ProgressStep[] {
            const visits = this.selectedNode === null ? [] : (this.visits.get(this.selectedNode) ?? []);
            return this.selectedExecutionId === null
                ? visits
                : visits.filter((visit) => visit.id === this.selectedExecutionId);
        },
        progress() {
            const states = new Map<string, string>();
            for (const [id, visits] of this.visits) {
                const last = visits.find((visit) => visit.current) ?? visits[visits.length - 1];
                const highlight = last.current && last.status !== 'awaiting_signal';
                states.set(id, highlight ? 'current' : last.outcome === 'rejected' ? 'rejected' : last.status);
            }
            return Object.fromEntries(states);
        },
        takenOutputs() {
            const taken = new Set(this.diagram.takenConnections);
            const outputs = new Map<string, string[]>();
            for (const edge of this.diagram.connections) {
                if (taken.has(edge.id)) {
                    const ports = outputs.get(edge.source) ?? [];
                    ports.push(edge.sourcePort);
                    outputs.set(edge.source, ports);
                }
            }
            return Object.fromEntries(outputs);
        },
        views() {
            const views = new Map<string, ApprovalNodeView>();
            for (const node of this.diagram.nodes) {
                const key = `${node.type}@${node.typeVersion}`;
                const presentation = this.approvalDesignerService.getNode(key);
                const visits = this.visits.get(node.id) ?? [];
                const step = visits.find((visit) => visit.current) ?? visits.at(-1);
                const reviewers =
                    step?.tasks.filter(({ status }) =>
                        step.current ? status === 'pending' : status !== 'transferred' && status !== 'cancelled',
                    ) ?? [];
                const names = reviewers.map((task) => task.name).join(this.$t('sw-approval-flow.detail.choiceSeparator'));
                const fixed = baseNodeView(node.ports, presentation, (snippet) =>
                    this.$te(snippet) ? this.$t(snippet) : undefined,
                );
                const view: ApprovalNodeView = {
                    ...fixed,
                    title: this.nodeTitle(node),
                    summary: step ? [names, step.statusLabel].filter(Boolean).join(' · ') : undefined,
                };
                if (node.branches.length) {
                    const fixedLabels = new Map(Object.entries(fixed.outputLabels ?? {}));
                    view.outputOrder = node.branches.map(({ id }) => id);
                    view.outputLabels = Object.fromEntries(
                        node.branches.map(({ id, label }, index) => [
                            id,
                            label ||
                                fixedLabels.get(id) ||
                                (label === null
                                    ? this.$t('sw-approval-flow.condition.fallback')
                                    : this.$t('sw-approval-flow.detail.numberedBranch', { number: index + 1 })),
                        ]),
                    );
                }
                views.set(node.id, view);
            }
            return Object.fromEntries(views);
        },
        tabs() {
            return this.diagrams.map((diagram, index) => ({
                name: diagram.id,
                label: `${index + 1} · ${diagram.meta.name}`,
            }));
        },
    },
    methods: {
        nodeTitle(node: ApprovalDiagram['nodes'][number]): string {
            if (node.name) {
                return node.name;
            }
            return node.labelSnippet && this.$te(node.labelSnippet)
                ? this.$t(node.labelSnippet)
                : `${node.type}@${node.typeVersion}`;
        },
        async focusExecution(execution: Pick<ProgressStep, 'id' | 'diagramId' | 'nodeId'>): Promise<void> {
            this.diagramId = execution.diagramId;
            this.selectedNode = execution.nodeId;
            this.selectedExecutionId = execution.id;
            await this.$nextTick();

            const canvas = this.$refs.canvas as ApprovalCanvasControls | undefined;
            const stage = this.$refs.stage as HTMLElement | undefined;
            canvas?.focus('node', execution.nodeId);
            stage?.focus({ preventScroll: true });
            stage?.scrollIntoView({ block: 'center' });
        },
        selectDiagram(id: string): void {
            this.diagramId = id;
            this.selectNode(null);
        },
        selectNode(id: string | null): void {
            this.selectedNode = id;
            this.selectedExecutionId = null;
        },
    },
});
