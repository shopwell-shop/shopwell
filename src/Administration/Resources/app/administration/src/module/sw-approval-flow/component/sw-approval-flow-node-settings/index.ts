/** @sw-package framework */
import { approvalEntryLabel } from '../../designer/approval-design-graph';
import type { PropType } from 'vue';
import type Repository from 'src/core/data/repository.data';
import type { ApprovalDesignNode } from '../../designer/approval-editor-session';
import type {
    ApprovalBusinessDescriptor,
    ApprovalDesignCatalog,
    ApprovalJsonValue,
    ApprovalPolicyDescriptor,
} from '../../approval-flow-design.types';
import {
    assigneeSources,
    reviewerRoleIds,
    reviewerUserIds,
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
        businessType: { type: String, default: undefined },
        formSchemaRef: { type: String, default: undefined },
        businessTypes: { type: Array as PropType<ApprovalBusinessDescriptor[]>, required: true },
        reviewerNames: { type: Object as PropType<Record<string, string>>, default: () => ({}) },
        approvalPolicies: { type: Array as PropType<ApprovalPolicyDescriptor[]>, default: () => [] },
        timeoutPolicies: { type: Array as PropType<ApprovalDesignCatalog['timeoutPolicies']>, default: () => [] },
        readOnly: { type: Boolean, default: false },
    },
    emits: ['update:configuration', 'select-business'],

    computed: {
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
        reviewerIds(): string[] {
            return reviewerUserIds(this.node);
        },
        assigneeToggles(): ApprovalAssigneeToggle[] {
            return this.approvalDesignerService.getAssigneeToggles();
        },
        timeout(): ApprovalTimeout | undefined {
            return this.node.config.timeout as ApprovalTimeout | undefined;
        },
        timeoutPolicyOptions(): { value: string; label: string; disabled?: boolean }[] {
            const options = this.timeoutPolicies.map(({ type, labelSnippet }) => ({
                value: type,
                label: this.$te(labelSnippet) ? this.$t(labelSnippet) : type,
            }));
            const saved = this.timeout?.policy;
            if (saved && !options.some(({ value }) => value === saved)) {
                return [
                    ...options,
                    {
                        value: saved,
                        label: this.$t('sw-approval-flow.designer.timeoutPolicyUnavailable', { type: saved }),
                        disabled: true,
                    },
                ];
            }

            return options;
        },
        timeoutHint(): string | undefined {
            if (this.timeout && this.timeoutPolicyOptions.length === 1) {
                return this.$t('sw-approval-flow.designer.timeoutSummary', { action: this.timeoutPolicyOptions[0].label });
            }

            return undefined;
        },
        policyKey(): string {
            const policy = this.node.config.policy as { kind: string; version?: string } | undefined;

            return `${policy?.kind ?? 'core:all'}@${policy?.version ?? '1.0.0'}`;
        },
        selectedPolicy(): ApprovalPolicyDescriptor | undefined {
            return this.approvalPolicies.find((policy) => policy.key === this.policyKey);
        },
        reviewerLimitHint(): string | undefined {
            const limit = this.selectedPolicy?.maxAssignees;
            if (limit === undefined || this.reviewerLimitError) {
                return undefined;
            }

            return this.$t('sw-approval-flow.designer.reviewerLimit', { count: limit }, limit);
        },
        reviewerLimitError(): { detail: string } | undefined {
            const limit = this.selectedPolicy?.maxAssignees;
            const selected = this.reviewerIds.length;
            if (limit !== undefined && selected > limit) {
                return { detail: this.$t('sw-approval-flow.designer.reviewerLimitExceeded', { selected, limit }) };
            }

            return undefined;
        },
        policyOptions() {
            const options = this.approvalPolicies.map(({ key, type, version, labelSnippet }) => {
                const label = this.$te(labelSnippet) ? this.$t(labelSnippet) : type;
                const hasOtherVersion = this.approvalPolicies.some(
                    (policy) => policy.type === type && policy.version !== version,
                );

                return { value: key, label: hasOtherVersion ? `${label} · ${version}` : label };
            });
            if (!options.some(({ value }) => value === this.policyKey)) {
                options.push({ value: this.policyKey, label: this.policyKey });
            }

            return options;
        },
        selectedBusinessKey(): string | undefined {
            return this.businessTypes.find(
                (business) =>
                    business.type === this.node.config.businessType && business.formSchemaId === this.formSchemaRef,
            )?.key;
        },
        businessOptions() {
            return this.businessTypes.map((business) => ({
                value: business.key,
                label: approvalEntryLabel(business, (key) => (this.$te(key) ? this.$t(key) : undefined)),
            }));
        },
    },

    methods: {
        selectBusinessVersion(key: string) {
            const business = this.businessTypes.find((item) => item.key === key);
            if (business) {
                this.$emit('select-business', business.type, business.formSchemaId);
            }
        },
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
        updatePolicy(key: string): void {
            const policy = this.approvalPolicies.find((option) => option.key === key);
            if (policy && key !== this.policyKey) {
                this.update('policy', { kind: policy.type, version: policy.version, reject: 'veto' });
            }
        },
        updateReviewers(selected: string[]): void {
            const current = this.reviewerIds;
            const retained = current.filter((id) => selected.includes(id));
            const additions = selected.filter((id) => !current.includes(id));
            this.setReviewerOrder([...retained, ...additions]);
        },
        moveReviewer(index: number, offset: number): void {
            const ids = [...this.reviewerIds];
            const target = index + offset;
            [ids[index], ids[target]] = [ids[target], ids[index]];
            this.setReviewerOrder(ids);
        },
        setReviewerOrder(userIds: string[]): void {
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
