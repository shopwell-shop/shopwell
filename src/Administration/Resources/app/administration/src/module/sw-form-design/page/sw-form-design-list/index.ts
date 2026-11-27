/** @sw-package framework */
import template from './sw-form-design-list.html.twig';
import './sw-form-design-list.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-list',
    template,
    inject: ['repositoryFactory', 'acl'],
    data() {
        return {
            drafts: [] as { id: string; name: string; revision: number }[],
            loading: false,
            failed: false,
            request: 0,
            search: '',
            page: 1,
            limit: 25,
            total: 0,
        };
    },
    computed: {
        columns() {
            return ['name', 'revision'].map((property, position) => ({
                property,
                position,
                renderer: 'text' as const,
                sortable: false,
                label: this.$t(`sw-form-design.${property}`),
            }));
        },
    },
    created() {
        void this.load();
    },
    methods: {
        async load() {
            const request = ++this.request;
            this.loading = true;
            this.failed = false;
            const criteria = new Shopwell.Data.Criteria(this.page, this.limit);
            criteria.setTotalCountMode(1);
            criteria.addIncludes({ form_draft: ['id', 'name', 'revision'] });
            criteria.addSorting(Shopwell.Data.Criteria.sort('name'));
            criteria.addSorting(Shopwell.Data.Criteria.sort('id'));
            if (this.search) {
                criteria.addFilter(Shopwell.Data.Criteria.contains('name', this.search));
            }
            try {
                const result = await this.repositoryFactory.create('form_draft').search(criteria, Shopwell.Context.api);
                if (request === this.request) {
                    this.drafts = result.map(({ id, name, revision }) => ({ id, name, revision }));
                    this.total = result.total ?? 0;
                }
            } catch {
                if (request === this.request) {
                    this.failed = true;
                    this.drafts = [];
                    this.total = 0;
                }
            } finally {
                if (request === this.request) {
                    this.loading = false;
                }
            }
        },
        onSearch(term: string) {
            this.search = term.trim();
            this.paginate(1);
        },
        paginate(page: number, limit?: number) {
            this.page = page;
            this.limit = limit ?? this.limit;
            void this.load();
        },
    },
});
