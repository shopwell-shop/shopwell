/** @sw-package framework */
import { MtCollapsible, MtCollapsibleContent, MtCollapsibleTrigger } from '@shopwell-ag/meteor-component-library';
import { approvalEntryLabel } from '../../designer/approval-design-graph';
import type { PropType } from 'vue';
import type Repository from 'src/core/data/repository.data';
import type { ApprovalDesignNode } from '../../designer/approval-editor-session';
import type { ApprovalBusinessDescriptor, ApprovalJsonValue } from '../../service/approval-flow-design.api.service';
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

type FieldRule = { field: string; access: 'readOnly' | 'hidden' | 'editable'; required?: boolean };
type FormProperty = { title?: string; 'x-shopwell-label-snippet'?: string; properties?: FormProperties };
type FormProperties = Record<string, FormProperty | boolean>;

function formFields(
    properties: FormProperties,
    translate: (snippet: string) => string | undefined,
    prefix = 'form',
    parentLabel = '',
): { path: string; label: string }[] {
    return Object.entries(properties).flatMap(([name, property]) => {
        if (!name || name.includes('.') || property === false) {
            return [];
        }
        const path = `${prefix}.${name}`;
        const schema = property === true ? {} : property;
        const snippet = schema['x-shopwell-label-snippet'];
        const title = (snippet && translate(snippet)) || schema.title || name;
        const label = parentLabel ? `${parentLabel} / ${title}` : title;
        if (schema.properties) {
            return formFields(schema.properties, translate, path, label);
        }
        return [{ path, label }];
    });
}

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    components: { MtCollapsible, MtCollapsibleContent, MtCollapsibleTrigger },
    inject: ['repositoryFactory', 'acl', 'approvalDesignerService'],
    props: {
        node: { type: Object as PropType<ApprovalDesignNode>, required: true },
        businessType: { type: String, default: undefined },
        formSchemaRef: { type: String, default: undefined },
        businessTypes: { type: Array as PropType<ApprovalBusinessDescriptor[]>, required: true },
        readOnly: { type: Boolean, default: false },
    },
    emits: ['update:configuration', 'select-business'],

    computed: {
        fieldRules(): FieldRule[] {
            return (this.node.config.fields ?? []) as FieldRule[];
        },
        fieldPermissions() {
            const business = this.businessTypes.find(
                (item) => item.type === this.businessType && item.formSchemaId === this.formSchemaRef,
            );
            const schema = business ? (JSON.parse(business.formSchema) as FormProperty) : {};
            const fields = formFields(schema.properties ?? {}, (key) => (this.$te(key) ? this.$t(key) : undefined));
            const labels = new Map(fields.map(({ path, label }) => [path, label]));
            const accessByPath = new Map(this.fieldRules.map((rule) => [rule.field, rule.access]));
            for (const path of accessByPath.keys()) {
                if (!labels.has(path)) {
                    labels.set(path, path);
                }
            }
            return Array.from(labels, ([path, label]) => ({ path, label, access: accessByPath.get(path) ?? 'default' }));
        },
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
            return reviewerUserIds(this.node);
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
        setFieldAccess(path: string, access: 'default' | 'readOnly' | 'hidden'): void {
            if (access === 'default') {
                this.update(
                    'fields',
                    this.fieldRules.filter((rule) => rule.field !== path),
                );
                return;
            }
            const replacement = { field: path, access, required: false };
            const fields = this.fieldRules.some((rule) => rule.field === path)
                ? this.fieldRules.map((rule) => (rule.field === path ? { ...rule, ...replacement } : rule))
                : [...this.fieldRules, replacement];
            this.update('fields', fields);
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
