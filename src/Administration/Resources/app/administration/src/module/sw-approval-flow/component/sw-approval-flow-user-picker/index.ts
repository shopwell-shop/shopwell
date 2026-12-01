/** @sw-package framework */
import type { PropType } from 'vue';
import type Repository from 'src/core/data/repository.data';
import template from './sw-approval-flow-user-picker.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: ['repositoryFactory', 'acl'],
    props: {
        value: { type: Array as PropType<string[]>, required: true },
        label: { type: String, required: true },
        disabled: { type: Boolean, default: false },
    },
    emits: ['update:value'],
    computed: {
        users(): Repository<'user'> {
            return this.repositoryFactory.create('user');
        },
        canReadUsers(): boolean {
            return this.acl.can('user:read');
        },
        reviewerCriteria() {
            const { Criteria } = Shopwell.Data;

            return new Criteria(1, 25)
                .addFilter(Criteria.equals('active', true))
                .addSorting(Criteria.sort('username', 'ASC'));
        },
    },
});
