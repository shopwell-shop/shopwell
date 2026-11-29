/** @sw-package framework */
import type { PropType } from 'vue';
import type FormControlRegistry from 'src/app/service/form-control-registry';
import { ADD_CONDITION_BRANCH } from '../../designer/approval-condition-branch';
import { ORDER_CONDITION_BRANCHES } from '../../designer/approval-condition-branch-order';
import { REMOVE_CONDITION_BRANCH } from '../../designer/approval-condition-branch-removal';
import { conditionProblem } from '../../designer/approval-condition-diagnostics';
import { fromMinorUnits, parseMinorUnits } from 'src/core/service/utils/currency.utils';
import type { ApprovalBusinessDescriptor } from '../../service/approval-flow-design.api.service';
import type { ApprovalDesignNode } from '../../designer/approval-editor-session';
import { conditionFieldLabel, conditionFields } from '../../designer/approval-condition-fields';
import type { ConditionField, ConditionBranch, ConditionRule } from '../../designer/approval-condition.extension';
import template from './sw-approval-flow-condition-settings.html.twig';
import './sw-approval-flow-condition-settings.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inheritAttrs: false,
    inject: ['formControlRegistry', 'approvalDesignerService'],
    props: {
        node: { type: Object as PropType<ApprovalDesignNode>, required: true },
        businessType: { type: String, default: undefined },
        formSchemaRef: { type: String, default: undefined },
        businessTypes: { type: Array as PropType<ApprovalBusinessDescriptor[]>, required: true },
        settingsFocus: { type: Object as PropType<{ path?: string; output?: string }>, default: null },
        readOnly: { type: Boolean, default: false },
    },
    emits: [
        'update:configuration',
        'run-action',
        'select-output',
        'open-dialog',
    ],

    data() {
        return { selectedId: '', editingAmount: null as { key: string; text: string } | null };
    },

    computed: {
        branches(): ConditionBranch[] {
            return this.node.config.branches as ConditionBranch[];
        },
        active(): ConditionBranch | undefined {
            if (this.selectedId === 'fallback') {
                return;
            }
            return this.branches.find(({ id }) => id === this.selectedId) ?? this.branches[0];
        },
        branchOptions() {
            return [
                ...this.branches.map(({ id, label }, index) => ({
                    value: id,
                    label: `${index + 1}. ${label || this.$t('sw-approval-flow.node.condition')}`,
                })),
                { value: 'fallback', label: this.$t('sw-approval-flow.condition.fallback') },
            ];
        },
        business(): ApprovalBusinessDescriptor | undefined {
            return this.businessTypes.find(
                (item) => item.type === this.businessType && item.formSchemaId === this.formSchemaRef,
            );
        },
        fields(): Record<string, ConditionField> {
            return conditionFields(this.approvalDesignerService.conditionOperators, this.business);
        },
        valueInputs(): Record<string, ReturnType<FormControlRegistry['getInput']>> {
            return Object.fromEntries(
                Object.entries(this.fields).map(([key, field]) => [
                    key,
                    this.formControlRegistry.getInput({ type: field.type, format: field.format }),
                ]),
            );
        },
        fieldOptions() {
            return Object.entries(this.fields)
                .filter(([, field]) => field['x-shopwell-condition']?.operators.length)
                .map(([value, field]) => ({
                    value,
                    label: conditionFieldLabel(value, field, (key) => this.$t(key)),
                }));
        },
    },

    watch: {
        branches(current: ConditionBranch[], previous: ConditionBranch[]) {
            if (current.length > previous.length) {
                const added = current.find((branch) => !previous.some(({ id }) => id === branch.id));
                if (added) {
                    this.selectOutput(added.id);
                }
            } else if (
                this.selectedId &&
                this.selectedId !== 'fallback' &&
                !current.some(({ id }) => id === this.selectedId)
            ) {
                this.selectOutput(current[0]?.id ?? 'fallback');
            }
        },
        settingsFocus: {
            immediate: true,
            handler(focus: { path?: string; output?: string } | null) {
                if (focus?.output) {
                    this.selectedId = focus.output;
                    this.editingAmount = null;
                    return;
                }
                const match = focus?.path?.match(/^\/branches\/(\d+)\/groups\/(\d+)\/(\d+)(?:\/|$)/);
                if (!match) {
                    return;
                }
                const branch = this.branches[Number(match[1])];
                if (!branch?.groups[Number(match[2])]?.[Number(match[3])]) {
                    return;
                }
                this.selectedId = branch.id;
                void this.$nextTick(() => {
                    const row = (this.$refs.panel as HTMLElement | undefined)?.querySelector<HTMLElement>(
                        `[data-condition-row="${match[2]}-${match[3]}"]`,
                    );
                    row?.focus();
                });
            },
        },
    },

    methods: {
        ruleError(rule: ConditionRule, target: 'field' | 'value'): { detail: string } | undefined {
            const problem = this.business
                ? conditionProblem(rule, this.fields, this.approvalDesignerService.conditionOperators)
                : undefined;
            if (!problem) {
                return undefined;
            }
            const presentation = this.approvalDesignerService.conditionOperators.get(rule.operator);
            const field = this.fields[rule.field ?? ''];
            const customValueProblem =
                presentation?.valueComponent && field && presentation.valueProblem?.(rule.value, field) === problem;
            const valueError =
                !!customValueProblem || ['optionUnavailable', 'invalidDate', 'chooseOptions'].includes(problem);
            if ((target === 'value') !== valueError) {
                return undefined;
            }
            return {
                detail:
                    target === 'value'
                        ? this.$t(`sw-approval-flow.condition.${problem}`)
                        : `${rule.field} · ${this.$t(`sw-approval-flow.condition.${problem}`)}`,
            };
        },
        save(branches: ConditionBranch[]): void {
            this.$emit('update:configuration', { branches });
        },
        updateBranch(update: Partial<ConditionBranch>): void {
            this.save(this.branches.map((branch) => (branch === this.active ? { ...branch, ...update } : branch)));
        },
        selectOutput(id: string): void {
            this.selectedId = id;
            this.editingAmount = null;
            this.$emit('select-output', id);
        },
        addBranch(): void {
            this.$emit('run-action', ADD_CONDITION_BRANCH);
        },
        removeBranch(): void {
            if (this.active) {
                this.$emit('open-dialog', REMOVE_CONDITION_BRANCH, { conditionId: this.node.id, branchId: this.active.id });
            }
        },
        orderBranches(): void {
            this.selectedId = this.active?.id ?? 'fallback';
            this.$emit('open-dialog', ORDER_CONDITION_BRANCHES, { conditionId: this.node.id });
        },
        setGroup(index: number, rules: ConditionRule[]): void {
            if (!this.active) {
                return;
            }
            const groups = [...this.active.groups];
            groups.splice(index, 1, ...(rules.length ? [rules] : []));
            this.updateBranch({ groups });
        },
        setRule(group: number, row: number, rule: ConditionRule): void {
            const rules = [...(this.active?.groups[group] ?? [])];
            rules[row] = rule;
            this.setGroup(group, rules);
        },
        chooseField(group: number, row: number, field: string): void {
            const config = this.fields[field]['x-shopwell-condition'];
            this.setRule(group, row, { field, operator: config?.operators[0], currencyField: config?.currencyField });
        },
        valueComponent(operator?: string) {
            return this.approvalDesignerService.conditionOperators.get(operator)?.valueComponent;
        },
        requiresValue(operator?: string): boolean {
            return this.approvalDesignerService.conditionOperators.get(operator)?.requiresValue !== false;
        },
        choiceValue(rule: ConditionRule): string | string[] | undefined {
            const options = this.fields[rule.field ?? '']?.options;
            if (Array.isArray(rule.value)) {
                return rule.value.filter((id) => options?.some((option) => option.value === id));
            }
            return typeof rule.value === 'string' && options?.some((option) => option.value === rule.value)
                ? rule.value
                : undefined;
        },
        multipleChoices(operator?: string): boolean {
            return this.approvalDesignerService.conditionOperators.get(operator)?.multiple === true;
        },
        chooseOperator(group: number, row: number, rule: ConditionRule, operator: string): void {
            if (!this.requiresValue(operator)) {
                this.setRule(group, row, { field: rule.field, operator });
                return;
            }

            if (operator !== rule.operator && (this.valueComponent(operator) || this.valueComponent(rule.operator))) {
                this.setRule(group, row, { field: rule.field, operator });
                return;
            }
            let value = rule.value;
            if (this.multipleChoices(operator) && typeof value === 'string') {
                value = [value];
            } else if (!this.multipleChoices(operator) && Array.isArray(value)) {
                value = value.length === 1 ? value[0] : undefined;
            }
            this.setRule(group, row, { ...rule, operator, value });
        },
        operators(field?: string) {
            return (this.fields[field ?? '']?.['x-shopwell-condition']?.operators ?? []).map((value) => ({
                value,
                label: this.approvalDesignerService.conditionOperators.get(value)?.label((key) => this.$t(key)) ?? value,
            }));
        },
        setValue(group: number, row: number, rule: ConditionRule, input: unknown): void {
            const normalize = this.valueInputs[rule.field ?? '']?.normalize;
            const value = normalize ? normalize(input) : input;
            this.setRule(group, row, {
                ...rule,
                value:
                    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : undefined,
            });
        },
        setCurrency(group: number, row: number, rule: ConditionRule, input: string): void {
            this.setRule(group, row, { ...rule, currency: input.trim().toUpperCase(), value: undefined });
        },
        amountText(key: string, rule: ConditionRule): string {
            if (this.editingAmount?.key === key) {
                return this.editingAmount.text;
            }
            return fromMinorUnits(typeof rule.value === 'number' ? rule.value : null, rule.currency);
        },
        setAmount(group: number, row: number, rule: ConditionRule, text: string): void {
            this.editingAmount = { key: `${group}:${row}`, text };
            const amount = rule.currency ? parseMinorUnits(text, rule.currency) : null;
            this.setRule(group, row, { ...rule, value: amount ?? undefined });
        },
    },
});
