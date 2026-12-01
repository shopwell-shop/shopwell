/** @sw-package framework */
import { computed, type PropType } from 'vue';
import { useApprovalAssigneeNames } from '../../designer/use-approval-assignee-names';
import type { ApprovalDesignGraph, ApprovalDesignCatalog } from '../../approval-flow-design.types';
import { publicationChanges } from '../../designer/approval-publication-changes';
import template from './sw-approval-flow-version-comparison.html.twig';
import './sw-approval-flow-version-comparison.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: ['approvalDesignerService'],
    props: {
        definitionId: { type: String, default: null },
        heading: { type: String, required: true },
        previousGraph: { type: Object as PropType<ApprovalDesignGraph>, default: null },
        graph: { type: Object as PropType<ApprovalDesignGraph>, required: true },
        catalog: { type: Object as PropType<ApprovalDesignCatalog>, default: null },
    },
    setup(props) {
        const graphs = computed(() => ({
            ...props.graph,
            nodes: [...props.graph.nodes, ...(props.previousGraph?.nodes ?? [])],
        }));
        return { assigneeNames: useApprovalAssigneeNames(graphs) };
    },
    computed: {
        review() {
            const current = this.describeNodes(this.graph);
            if (!this.previousGraph) {
                return {
                    overview: [...current].map(([id, view]) => ({ id, title: view.title, icon: view.icon })),
                    changes: [],
                };
            }
            const before = this.describeNodes(this.previousGraph);
            return {
                overview: [],
                changes: publicationChanges(
                    { graph: this.previousGraph, views: before },
                    { graph: this.graph, views: current },
                    (key) => this.$t(key),
                ),
            };
        },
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
    },
});
