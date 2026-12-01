/** @sw-package framework */
import { MtCollapsible, MtCollapsibleContent, MtCollapsibleTrigger } from '@shopwell-ag/meteor-component-library';
import type { PropType } from 'vue';
import type { ApprovalBusinessDescriptor } from '../../approval-flow-design.types';
import template from './sw-approval-flow-field-access.html.twig';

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
    props: {
        rules: { type: Array as PropType<FieldRule[]>, default: () => [] },
        titleSnippet: { type: String, default: 'sw-approval-flow.designer.fieldAccess.title' },
        businessType: { type: String, default: undefined },
        formSchemaRef: { type: String, default: undefined },
        businessTypes: { type: Array as PropType<ApprovalBusinessDescriptor[]>, required: true },
        readOnly: { type: Boolean, default: false },
    },
    emits: ['update:rules'],
    computed: {
        fieldPermissions() {
            const business = this.businessTypes.find(
                (item) => item.type === this.businessType && item.formSchemaId === this.formSchemaRef,
            );
            const schema = business ? (JSON.parse(business.formSchema) as FormProperty) : {};
            const fields = formFields(schema.properties ?? {}, (key) => (this.$te(key) ? this.$t(key) : undefined));
            const labels = new Map(fields.map(({ path, label }) => [path, label]));
            const accessByPath = new Map(this.rules.map((rule) => [rule.field, rule.access]));
            for (const path of accessByPath.keys()) {
                if (!labels.has(path)) {
                    labels.set(path, path);
                }
            }
            return Array.from(labels, ([path, label]) => ({ path, label, access: accessByPath.get(path) ?? 'default' }));
        },
    },
    methods: {
        setFieldAccess(path: string, access: 'default' | 'readOnly' | 'hidden'): void {
            if (access === 'default') {
                this.$emit(
                    'update:rules',
                    this.rules.filter((rule) => rule.field !== path),
                );
                return;
            }
            const replacement = { field: path, access, required: false };
            const fields = this.rules.some((rule) => rule.field === path)
                ? this.rules.map((rule) => (rule.field === path ? { ...rule, ...replacement } : rule))
                : [...this.rules, replacement];
            this.$emit('update:rules', fields);
        },
    },
});
