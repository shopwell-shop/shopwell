/** @sw-package framework */
import type { PropType } from 'vue';
import type Repository from 'src/core/data/repository.data';
import type { ApprovalDesignNode } from '../../designer/approval-editor-session';
import type { ApprovalBusinessDescriptor, ApprovalJsonValue } from '../../service/approval-flow-design.api.service';
import {
    assigneeSources,
    reviewerRoleIds,
    withAssigneeSource,
    withReviewerRoles,
} from '../../designer/approval-assignee-sources';
import type { ApprovalAssigneeToggle } from '../../designer/approval-designer.service';
import template from './sw-approval-flow-node-settings.html.twig';

type ApprovalTimeout = { minutes: number; policy: string };

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: ['repositoryFactory', 'acl', 'approvalDesignerService'],
    props: {
        node: { type: Object as PropType<ApprovalDesignNode>, required: true },
        businessTypes: { type: Array as PropType<ApprovalBusinessDescriptor[]>, required: true },
        readOnly: { type: Boolean, default: false },
    },
    emits: ['update:configuration', 'select-business'],

    computed: {
        users(): Repository<'user'> {
            return this.repositoryFactory.create('user');
        },
        canReadUsers(): boolean {
            return this.acl.can('user:read');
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
        roleIds(): string[] {
            return reviewerRoleIds(this.node);
        },
        reviewerCriteria() {
            const { Criteria } = Shopwell.Data;

            return new Criteria(1, 25)
                .addFilter(Criteria.equals('active', true))
                .addSorting(Criteria.sort('username', 'ASC'));
        },
        reviewerIds(): string[] {
            const sources = assigneeSources(this.node).filter((source) => source.kind === 'core:users');

            return [...new Set(sources.flatMap((source) => source.userIds ?? []))];
        },
        assigneeToggles(): ApprovalAssigneeToggle[] {
            return this.approvalDesignerService.getAssigneeToggles();
        },
        timeout(): ApprovalTimeout | undefined {
            return this.node.config.timeout as ApprovalTimeout | undefined;
        },
        policy(): string {
            const policy = this.node.config.policy as { kind?: string } | undefined;

            return policy?.kind ?? 'core:all';
        },
        policyOptions() {
            const options = ['all', 'any', 'single'].map((name) => ({
                value: `core:${name}`,
                label: this.$t(`sw-approval-flow.designer.policy.${name}`),
            }));
            if (!options.some((option) => option.value === this.policy)) {
                options.push({ value: this.policy, label: this.policy });
            }

            return options;
        },
        businessOptions() {
            return Array.from(
                new Map(
                    this.businessTypes.map((business) => [
                        business.type,
                        {
                            value: business.type,
                            label: this.$te(business.labelSnippet) ? this.$t(business.labelSnippet) : business.type,
                        },
                    ]),
                ).values(),
            );
        },
    },

    methods: {
        update(key: string, value: ApprovalJsonValue): void {
            this.$emit('update:configuration', { ...this.node.config, [key]: value });
        },
        updateTimeout(minutes: number | null): void {
            if (minutes) {
                this.update('timeout', { minutes, policy: this.timeout?.policy ?? 'core:notify' });
                return;
            }

            const configuration = { ...this.node.config };
            delete configuration.timeout;
            this.$emit('update:configuration', configuration);
        },
        updatePolicy(kind: string): void {
            if (kind !== this.policy) {
                this.update('policy', { kind, reject: 'veto' });
            }
        },
        updateReviewers(userIds: string[]): void {
            const sources = assigneeSources(this.node).filter((source) => source.kind !== 'core:users');
            if (userIds.length) {
                sources.unshift({ kind: 'core:users', userIds });
            }
            this.update('assignees', sources.length ? sources : [{ kind: 'core:users' }]);
        },
        updateReviewerRoles(ids: string[]): void {
            this.update('assignees', withReviewerRoles(this.node, ids));
        },
        hasAssigneeSource({ kind, version }: ApprovalAssigneeToggle): boolean {
            return assigneeSources(this.node).some((source) => source.kind === kind && source.version === version);
        },
        toggleAssigneeSource({ kind, version }: ApprovalAssigneeToggle, enabled: boolean): void {
            this.update('assignees', withAssigneeSource(this.node, kind, version, enabled ? {} : null));
        },
    },
});
