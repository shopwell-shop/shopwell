/** @sw-package framework */
import type { PropType } from 'vue';
import type {
    ApprovalRequest,
    ApprovalStatus,
    ApprovalView,
    SubmissionDraft,
} from '../../service/approval-flow.api.service';
import template from './sw-approval-flow-list.html.twig';
import './sw-approval-flow-list.scss';

type ListView = ApprovalView | 'drafts';

const statuses: ApprovalStatus[] = [
    'draft',
    'running',
    'suspended',
    'completed',
    'terminated',
    'withdrawn',
];

function routeInteger(value: unknown, fallback: number): number {
    if (typeof value !== 'string' || !/^\d+$/.test(value)) {
        return fallback;
    }
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-list',
    template,
    inject: ['approvalFlowApiService', 'acl'],
    props: {
        view: { type: String as PropType<ListView>, required: true },
    },
    data() {
        return {
            submissionOpen: false,
            requests: [] as (ApprovalRequest | SubmissionDraft)[],
            total: 0,
            isLoading: false,
            hasError: false,
            loadRevision: 0,
        };
    },
    metaInfo() {
        return { title: this.$createTitle() };
    },
    computed: {
        page(): number {
            return routeInteger(this.$route.query.page, 1);
        },
        limit(): number {
            return Math.min(100, routeInteger(this.$route.query.limit, 25));
        },
        status(): ApprovalStatus | '' {
            return statuses.find((status) => status === this.$route.query.status) ?? '';
        },
        term(): string {
            return typeof this.$route.query.term === 'string' ? this.$route.query.term.trim() : '';
        },
        draftId(): string | null {
            const id = this.$route.query.draft;
            return this.view === 'drafts' && typeof id === 'string' ? id : null;
        },
        requestParameters() {
            return {
                view: this.view,
                limit: this.limit,
                offset: (this.page - 1) * this.limit,
                ...(this.status ? { status: this.status } : {}),
                ...(this.term ? { term: this.term } : {}),
            };
        },
        tabs() {
            const views: ListView[] = ['todo', 'done', 'started'];
            if (this.acl.can('approval_flow.creator')) {
                views.push('drafts');
            }
            return views.map((view) => ({
                name: view,
                label: this.$t(`sw-approval-flow.views.${view}`),
            }));
        },
        statusOptions() {
            return [
                { value: '', label: this.$t('sw-approval-flow.list.allStatuses') },
                ...statuses.map((status) => ({ value: status, label: this.$t(`sw-approval-flow.status.${status}`) })),
            ];
        },
        columns() {
            const labels: Record<string, string> =
                this.view === 'drafts'
                    ? {
                          title: this.$t('sw-approval-flow.list.request'),
                          updatedAt: this.$t('sw-approval-flow.list.updatedAt'),
                      }
                    : {
                          title: this.$t('sw-approval-flow.list.request'),
                          initiatorName: this.$t('sw-approval-flow.list.initiator'),
                          status: this.$t('sw-approval-flow.list.status'),
                          createdAt: this.$t('sw-approval-flow.list.createdAt'),
                      };

            return Object.entries(labels).map(([property, label], position) => ({
                property,
                label,
                position,
                renderer: 'text' as const,
                sortable: false,
                allowResize: false,
            }));
        },
    },
    watch: {
        '$route.query.create': {
            immediate: true,
            handler(create: unknown) {
                if (create === 'true') {
                    this.submissionOpen = this.acl.can('approval_flow.creator');
                    void this.$router.replace({ query: { ...this.$route.query, create: undefined } });
                }
            },
        },
        requestParameters: {
            immediate: true,
            handler() {
                void this.loadRequests();
            },
        },
    },
    beforeUnmount() {
        this.loadRevision += 1;
    },
    methods: {
        async loadRequests(): Promise<void> {
            const revision = ++this.loadRevision;
            this.isLoading = true;
            this.hasError = false;
            this.requests = [];
            try {
                const { view, limit, offset, term, status } = this.requestParameters;
                const result =
                    view === 'drafts'
                        ? await this.approvalFlowApiService.searchDrafts({ limit, offset, term })
                        : await this.approvalFlowApiService.search({ view, limit, offset, term, status });
                if (revision !== this.loadRevision) {
                    return;
                }
                this.requests = result.data;
                this.total = result.meta.total;
            } catch {
                if (revision === this.loadRevision) {
                    this.hasError = true;
                    this.total = 0;
                }
            } finally {
                if (revision === this.loadRevision) {
                    this.isLoading = false;
                }
            }
        },
        onViewChange(view: ListView): void {
            void this.$router.push({
                name: `sw.approval.flow.${view}`,
                query: { limit: String(this.limit), ...(this.term ? { term: this.term } : {}) },
            });
        },
        onStatusChange(status: ApprovalStatus | '', close: () => void): void {
            close();
            void this.$router.push({
                name: this.$route.name,
                query: {
                    limit: String(this.limit),
                    ...(status ? { status } : {}),
                    ...(this.term ? { term: this.term } : {}),
                },
            });
        },
        onSearch(value: string): void {
            const term = value.trim();
            void this.$router.push({
                name: this.$route.name,
                query: {
                    limit: String(this.limit),
                    ...(this.status ? { status: this.status } : {}),
                    ...(term ? { term } : {}),
                },
            });
        },
        onPageChange({ page, limit }: { page: number; limit: number }): void {
            void this.$router.push({
                name: this.$route.name,
                query: { ...this.$route.query, page: String(page), limit: String(limit) },
            });
        },
        closeSubmission() {
            this.submissionOpen = false;
            if (this.draftId) {
                void this.$router.replace({ query: { ...this.$route.query, draft: undefined } });
            }
        },
        detailRoute(id: string) {
            if (this.view === 'drafts') {
                return { name: 'sw.approval.flow.drafts', query: { ...this.$route.query, draft: id } };
            }
            return { name: 'sw.approval.flow.detail', params: { id }, query: { ...this.$route.query, view: this.view } };
        },
        date(value: string | null): string {
            return value
                ? Shopwell.Utils.format.date(value, { hour: '2-digit', minute: '2-digit' })
                : this.$t('sw-approval-flow.general.notAvailable');
        },
    },
});
