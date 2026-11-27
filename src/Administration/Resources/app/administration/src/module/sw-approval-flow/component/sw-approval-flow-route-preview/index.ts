/** @sw-package framework */
import type { PropType } from 'vue';
import type { HttpError } from 'src/core/factory/http-client.types';
import { previewOutputs } from '../../designer/approval-preview-path';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import type {
    ApprovalDesignGraph,
    ApprovalJsonValue,
    ApprovalPreviewStep,
    ApprovalRoutePreview,
} from '../../service/approval-flow-design.api.service';
import template from './sw-approval-flow-route-preview.html.twig';
import './sw-approval-flow-route-preview.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: ['approvalFlowDesignApiService'],
    props: {
        graph: { type: Object as PropType<ApprovalDesignGraph>, required: true },
        views: { type: Object as PropType<Record<string, ApprovalNodeView>>, required: true },
        formComponent: { type: String, required: true },
        selectedNodeId: { type: String, default: null },
        preview: { type: Object as PropType<ApprovalRoutePreview | null>, default: null },
    },
    emits: [
        'trace',
        'focus-node',
        'focus-diagnostic',
        'close',
    ],
    data() {
        return {
            initiatorId: null as string | null,
            form: null as Record<string, ApprovalJsonValue> | null,
            error: '',
            loading: false,
            sequence: 0,
        };
    },
    computed: {
        rows() {
            const outputs = previewOutputs(this.graph, this.preview);
            const locale = Shopwell.Store.get('session').currentLocale ?? 'en-US';
            const namesFormat = new Intl.ListFormat(locale, { type: 'unit' });
            return (this.preview?.steps ?? []).map((step) => {
                const view = this.views[step.nodeId];
                const icon = view?.icon ?? 'regular-square';
                const explanation = this.explain(step, view, outputs.get(step.nodeId));
                if (explanation) {
                    return { step, icon, ...explanation };
                }

                const names = namesFormat.format(step.assigneeIds?.map((id) => this.preview?.names[id] ?? id) ?? []);
                const nodeTitle = view?.title ?? step.nodeId;
                const description = this.describe(step);
                return {
                    step,
                    icon,
                    title: names || nodeTitle,
                    caption: names ? [nodeTitle, description].filter(Boolean).join(' · ') : description,
                    comparisons: [],
                };
            });
        },
        requesterCriteria() {
            const { Criteria } = Shopwell.Data;

            return new Criteria(1, 25).addFilter(Criteria.equals('active', true));
        },
    },
    watch: {
        selectedNodeId: {
            flush: 'post',
            handler() {
                (this.$el as HTMLElement).querySelector('[aria-expanded="true"]')?.scrollIntoView?.({ block: 'nearest' });
            },
        },
        graph: 'reset',
        form: { deep: true, handler: 'reset' },
        initiatorId: 'reset',
    },
    deactivated() {
        this.reset();
    },
    beforeUnmount() {
        this.sequence += 1;
    },
    methods: {
        reset(): void {
            this.sequence += 1;
            this.loading = false;
            this.error = '';
            this.$emit('trace', null);
        },
        async run(): Promise<void> {
            if (!this.initiatorId || !this.form) {
                return;
            }

            this.reset();
            const sequence = this.sequence;
            this.loading = true;
            try {
                const result = await this.approvalFlowDesignApiService.previewRoute(this.graph, this.initiatorId, this.form);
                if (sequence === this.sequence) {
                    this.$emit('trace', result);
                    const stopped = result.steps.find((step) => step.problem);
                    if (stopped) {
                        this.$emit('focus-node', stopped.nodeId);
                    }
                }
            } catch (error) {
                if (sequence !== this.sequence) {
                    return;
                }
                this.showError(error);
            } finally {
                if (sequence === this.sequence) {
                    this.loading = false;
                }
            }
        },
        showError(error: unknown): void {
            const response = (
                error as HttpError<{ errors?: { detail?: string; meta?: { parameters?: { path?: string } } }[] }>
            ).response;
            const detail = response?.data.errors?.[0];
            this.error = detail?.detail ?? this.$t('sw-approval-flow.preview.failed');
            const path = detail?.meta?.parameters?.path;
            if (path) {
                this.$emit('focus-diagnostic', path);
            }
        },
        explain(step: ApprovalPreviewStep, view: ApprovalNodeView | undefined, output?: string) {
            if (!output || !step.configurationPath || !this.form || step.problem || !view?.explainOutput) {
                return;
            }
            const reason = view.explainOutput(output, step.configurationPath, this.form, step.unmatchedPaths);
            if (reason) {
                return {
                    title: view.outputLabels?.[output] ?? view.title,
                    caption: reason.summary,
                    comparisons: reason.comparisons,
                };
            }
        },
        describe(step: ApprovalPreviewStep): string {
            if (step.problem) {
                const key = `sw-approval-flow.preview.problem.${step.problem}`;
                return this.$te(key) ? this.$t(key) : (step.message ?? this.$t('sw-approval-flow.preview.failed'));
            }
            if (step.policy) {
                const key = `sw-approval-flow.designer.policy.${step.policy.replace(/^core:/, '')}`;
                return this.$te(key) ? this.$t(key) : step.policy;
            }
            if (step.outcome) {
                return this.$t(`sw-approval-flow.designer.${step.outcome}`);
            }

            const view = this.views[step.nodeId];
            return (step.connectionIds ?? [])
                .map((id) => {
                    const edge = this.graph.connections.find((connection) => connection.id === id);
                    return (
                        edge &&
                        [view?.outputLabels?.[edge.sourcePort], view?.outputDescriptions?.[edge.sourcePort]]
                            .filter(Boolean)
                            .join(' · ')
                    );
                })
                .filter(Boolean)
                .join(' · ');
        },
    },
});
