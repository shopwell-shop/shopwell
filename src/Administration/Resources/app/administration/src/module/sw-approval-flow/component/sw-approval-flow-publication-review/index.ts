/** @sw-package framework */
import { computed, shallowRef, type PropType } from 'vue';
import { useApprovalAssigneeNames } from '../../designer/use-approval-assignee-names';
import type { ApprovalDesignGraph, ApprovalDesignCatalog } from '../../approval-flow-design.types';
import { publicationChanges } from '../../designer/approval-publication-changes';
import template from './sw-approval-flow-publication-review.html.twig';
import './sw-approval-flow-publication-review.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: ['approvalDesignerService', 'repositoryFactory'],
    props: {
        definitionId: { type: String, required: true },
        revision: { type: Number, required: true },
        graph: { type: Object as PropType<ApprovalDesignGraph>, required: true },
        catalog: { type: Object as PropType<ApprovalDesignCatalog>, default: null },
    },
    setup(props) {
        const baseline = shallowRef<{ revision: number; graph: ApprovalDesignGraph } | null>(null);
        const graphs = computed(() => ({
            ...props.graph,
            nodes: [...props.graph.nodes, ...(baseline.value?.graph.nodes ?? [])],
        }));
        return { baseline, assigneeNames: useApprovalAssigneeNames(graphs) };
    },
    data() {
        return { loading: true, failed: false };
    },
    computed: {
        review() {
            const current = this.describeNodes(this.graph);
            if (!this.baseline) {
                return {
                    overview: [...current].map(([id, view]) => ({ id, title: view.title, icon: view.icon })),
                    changes: [],
                };
            }
            const before = this.describeNodes(this.baseline.graph);
            return {
                overview: [],
                changes: publicationChanges(
                    { graph: this.baseline.graph, views: before },
                    { graph: this.graph, views: current },
                    (key) => this.$t(key),
                ),
            };
        },
    },
    mounted() {
        void this.loadBaseline();
    },
    methods: {
        describeNodes(graph: ApprovalDesignGraph) {
            const start = graph.nodes.find((node) => node.type === 'core:start');
            const views = this.catalog
                ? this.approvalDesignerService.nodeViews(
                      graph,
                      this.catalog,
                      {
                          assigneeNames: this.assigneeNames,
                          businessType:
                              typeof start?.config.businessType === 'string' ? start.config.businessType : undefined,
                      },
                      (key, count) => (this.$te(key) ? this.$t(key, count ?? 1) : undefined),
                  )
                : {};
            return new Map(
                graph.nodes.map((node) => {
                    const view = views[node.id] ?? { title: node.name ?? node.type };
                    const presentation = this.approvalDesignerService.getNode(node.type + '@' + node.typeVersion);
                    const fields = presentation?.reviewFields?.(node, view, (key) => (this.$te(key) ? this.$t(key) : key));
                    return [node.id, { ...view, fields }];
                }),
            );
        },
        async loadBaseline(): Promise<void> {
            this.loading = true;
            this.failed = false;
            try {
                const criteria = new Shopwell.Data.Criteria(1, 1);
                criteria.addFilter(Shopwell.Data.Criteria.equals('definitionId', this.definitionId));
                criteria.addSorting(Shopwell.Data.Criteria.sort('createdAt', 'DESC'));
                criteria.addSorting(Shopwell.Data.Criteria.sort('id', 'DESC'));
                criteria.addFields('id', 'draftRevision', 'graphJson');
                const releases = await this.repositoryFactory
                    .create('approval_flow_release')
                    .search(criteria, Shopwell.Context.api);
                const release = releases[0];
                this.baseline = release
                    ? { revision: release.draftRevision, graph: JSON.parse(release.graphJson) as ApprovalDesignGraph }
                    : null;
            } catch {
                this.failed = true;
            } finally {
                this.loading = false;
            }
        },
    },
});
