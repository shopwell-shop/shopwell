/** @sw-package framework */
import type { PropType } from 'vue';
import type Repository from 'src/core/data/repository.data';
import type { ApprovalDesignNode } from '../../designer/approval-editor-session';
import type { ApprovalDesignGraph } from '../../service/approval-flow-design.api.service';
import template from './sw-approval-flow-subflow-settings.html.twig';

const RELEASES_PER_PAGE = 25;

interface ReleaseOption {
    value: string;
    label: string;
    disabled: boolean;
}

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inheritAttrs: false,
    inject: ['repositoryFactory'],
    props: {
        node: { type: Object as PropType<ApprovalDesignNode>, required: true },
        businessType: { type: String, default: undefined },
        formSchemaRef: { type: String, default: undefined },
        readOnly: { type: Boolean, default: false },
    },
    emits: ['update:configuration'],

    data() {
        return {
            results: [] as ReleaseOption[],
            selection: null as ReleaseOption | null,
            term: '',
            page: 0,
            hasMore: true,
            isLoading: false,
            isLoadingSelection: false,
            searchError: false,
            selectionError: false,
            searchRevision: 0,
            selectionRevision: 0,
        };
    },

    computed: {
        releases(): Repository<'approval_flow_release'> {
            return this.repositoryFactory.create('approval_flow_release');
        },
        releaseId(): string | null {
            const releaseId = this.node.config.releaseId;

            return typeof releaseId === 'string' ? releaseId : null;
        },
        options(): ReleaseOption[] {
            const selection = this.selection;
            if (selection && !this.results.some((option) => option.value === selection.value)) {
                return [selection, ...this.results];
            }

            return this.results;
        },
        fieldError(): { detail: string } | null {
            if (this.selectionError) {
                return { detail: this.$t('sw-approval-flow.designer.subflowReleaseUnavailable') };
            }
            if (this.selection?.disabled) {
                return { detail: this.$t('sw-approval-flow.designer.subflowReleaseMismatch') };
            }
            if (this.searchError) {
                return { detail: this.$t('sw-approval-flow.designer.subflowReleasesUnavailable') };
            }

            return null;
        },
        formContract() {
            return [this.businessType, this.formSchemaRef];
        },
    },

    watch: {
        releaseId: {
            immediate: true,
            handler() {
                void this.loadSelection();
            },
        },
        formContract() {
            void this.searchReleases({ searchTerm: this.term });
            void this.loadSelection();
        },
    },

    created() {
        void this.loadMore();
    },

    beforeUnmount() {
        this.searchRevision += 1;
        this.selectionRevision += 1;
    },

    methods: {
        releaseCriteria(page: number) {
            const { Criteria } = Shopwell.Data;
            const criteria = new Criteria(page, RELEASES_PER_PAGE);
            criteria.addAssociation('definition');
            criteria.addIncludes({
                approval_flow_release: [
                    'id',
                    'draftRevision',
                    'createdAt',
                    'graphJson',
                    'definition',
                ],
                approval_flow_definition: ['id', 'name'],
            });

            return criteria;
        },
        releaseOption(release: Entity<'approval_flow_release'>): ReleaseOption {
            const graph = JSON.parse(release.graphJson) as ApprovalDesignGraph;
            const businessType = graph.nodes.find((node) => node.type === 'core:start')?.config.businessType;
            const name = release.definition?.name ?? graph.meta.name;
            const revision = release.draftRevision;
            const date = release.createdAt
                ? Shopwell.Utils.format.date(release.createdAt, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                : null;

            return {
                value: release.id,
                label: date
                    ? this.$t('sw-approval-flow.designer.subflowReleaseDatedOption', { name, revision, date })
                    : this.$t('sw-approval-flow.designer.subflowReleaseOption', { name, revision }),
                disabled: businessType !== this.businessType || graph.meta.formSchemaRef !== this.formSchemaRef,
            };
        },
        async loadSelection(): Promise<void> {
            const revision = ++this.selectionRevision;
            const releaseId = this.releaseId;
            this.selectionError = false;
            this.selection = this.results.find((option) => option.value === releaseId) ?? null;
            this.isLoadingSelection = Boolean(releaseId && !this.selection);
            if (!releaseId || this.selection) {
                return;
            }

            try {
                const release = await this.releases.get(
                    releaseId as EntityKey<'approval_flow_release'>,
                    Shopwell.Context.api,
                    this.releaseCriteria(1),
                );
                if (revision === this.selectionRevision) {
                    this.selection = release ? this.releaseOption(release) : null;
                    this.selectionError = !release;
                }
            } catch {
                if (revision === this.selectionRevision) {
                    this.selectionError = true;
                }
            } finally {
                if (revision === this.selectionRevision) {
                    this.isLoadingSelection = false;
                }
            }
        },
        async searchReleases({ searchTerm }: { searchTerm: string }): Promise<ReleaseOption[] | undefined> {
            const revision = ++this.searchRevision;
            this.term = searchTerm.trim();
            this.results.splice(0);
            this.page = 0;
            this.hasMore = true;
            this.isLoading = false;
            await this.loadMore();

            return revision === this.searchRevision ? this.results : undefined;
        },
        async loadMore(): Promise<void> {
            if (this.isLoading || !this.hasMore) {
                return;
            }

            const revision = this.searchRevision;
            const page = this.page + 1;
            const { Criteria } = Shopwell.Data;
            const criteria = this.releaseCriteria(page);
            criteria.setTerm(this.term);
            criteria.setTotalCountMode(2);
            criteria.addSorting(Criteria.sort('createdAt', 'DESC'));
            criteria.addSorting(Criteria.sort('id', 'DESC'));
            this.isLoading = true;
            this.searchError = false;
            try {
                const releases = await this.releases.search(criteria);
                if (revision === this.searchRevision) {
                    const seen = new Set(this.results.map((option) => option.value));
                    this.results.push(
                        ...releases.filter((release) => !seen.has(release.id)).map((release) => this.releaseOption(release)),
                    );
                    this.page = page;
                    this.hasMore = (releases.total ?? 0) > RELEASES_PER_PAGE;
                }
            } catch {
                if (revision === this.searchRevision) {
                    this.searchError = true;
                }
            } finally {
                if (revision === this.searchRevision) {
                    this.isLoading = false;
                }
            }
        },
        selectRelease(releaseId: string | null): void {
            if (this.readOnly || releaseId === this.releaseId) {
                return;
            }
            if (releaseId === null) {
                this.$emit('update:configuration', {});
                return;
            }
            const option = this.results.find((item) => item.value === releaseId);
            if (option && !option.disabled) {
                this.$emit('update:configuration', { releaseId });
            }
        },
    },
});
