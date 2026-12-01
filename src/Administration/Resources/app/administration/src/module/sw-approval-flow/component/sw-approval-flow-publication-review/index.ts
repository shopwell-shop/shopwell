/** @sw-package framework */
import { shallowRef, type PropType } from 'vue';
import type { ApprovalDesignGraph, ApprovalDesignCatalog } from '../../approval-flow-design.types';
import template from './sw-approval-flow-publication-review.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: ['repositoryFactory'],
    props: {
        definitionId: { type: String, required: true },
        revision: { type: Number, required: true },
        graph: { type: Object as PropType<ApprovalDesignGraph>, required: true },
        catalog: { type: Object as PropType<ApprovalDesignCatalog>, default: null },
    },
    setup() {
        const baseline = shallowRef<{ revision: number; graph: ApprovalDesignGraph } | null>(null);
        return { baseline };
    },
    data() {
        return {
            loading: true,
            failed: false,
        };
    },
    mounted() {
        void this.loadBaseline();
    },
    methods: {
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
