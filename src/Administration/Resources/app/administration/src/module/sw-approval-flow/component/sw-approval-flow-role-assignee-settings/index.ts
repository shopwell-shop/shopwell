/** @sw-package framework */
import type { PropType } from 'vue';
import type Repository from 'src/core/data/repository.data';
import type { ApprovalAssigneeOptions } from '../../designer/approval-designer.service';
import { selectedRoleIds } from '../../designer/approval-role-assignee.extension';
import template from './sw-approval-flow-role-assignee-settings.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: ['repositoryFactory', 'acl'],
    props: {
        options: { type: Array as PropType<ApprovalAssigneeOptions[]>, required: true },
        disabled: { type: Boolean, default: false },
    },
    emits: ['update:options'],
    computed: {
        roleIds(): string[] {
            return selectedRoleIds(this.options);
        },
        roleRepository(): Repository<'acl_role'> {
            return this.repositoryFactory.create('acl_role');
        },
        roleCriteria() {
            const { Criteria } = Shopwell.Data;

            return new Criteria(1, 25)
                .addFilter(Criteria.equals('app.id', null))
                .addFilter(Criteria.equals('deletedAt', null))
                .addSorting(Criteria.sort('name', 'ASC'));
        },
    },
    methods: {
        updateRoles(roleIds: string[]): void {
            this.$emit('update:options', roleIds.length ? [{ roleIds }] : []);
        },
    },
});
