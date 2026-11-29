/** @sw-package framework */
import { conditionFieldLabel } from './approval-condition-fields';
import type ApprovalConditionRegistry from './approval-condition-registry';
import type { ConditionBranch, ConditionField, ConditionRule } from './approval-condition.extension';

/** @private */
export function conditionProblem(
    rule: ConditionRule,
    fields: Record<string, ConditionField>,
    registry: ApprovalConditionRegistry,
): string | undefined {
    if (!rule.field) {
        return undefined;
    }
    const field = fields[rule.field];
    const declaration = field?.['x-shopwell-condition'];
    if (!declaration?.operators.length) {
        return 'fieldUnavailable';
    }
    if (
        rule.currencyField !== declaration.currencyField ||
        (rule.currencyField && fields[rule.currencyField]?.type !== 'string')
    ) {
        return 'currencyChanged';
    }
    if (rule.operator && !declaration.operators.includes(rule.operator)) {
        return 'operatorUnavailable';
    }
    return operandProblem(rule, field, registry);
}

function operandProblem(
    rule: ConditionRule,
    field: ConditionField,
    registry: ApprovalConditionRegistry,
): string | undefined {
    const operator = registry.get(rule.operator);
    if (operator?.requiresValue === false) {
        return rule.value === undefined ? undefined : 'valueTypeChanged';
    }
    return operator?.valueProblem ? operator.valueProblem(rule.value, field) : valueProblem(rule.value, field);
}

function valueProblem(value: ConditionRule['value'], field: ConditionField): string | undefined {
    if (value === undefined) {
        return undefined;
    }
    if (typeof value === 'object') {
        return 'valueTypeChanged';
    }
    if (typeof value === 'boolean') {
        return field.type === 'boolean' ? undefined : 'valueTypeChanged';
    }
    if (field.options) {
        return field.options.some((option) => option.value === value) ? undefined : 'optionUnavailable';
    }
    if (typeof value === 'string') {
        return field.type === 'string' ? undefined : 'valueTypeChanged';
    }
    return field.type === 'number' || (field.type === 'integer' && Number.isSafeInteger(value))
        ? undefined
        : 'valueTypeChanged';
}

/** @private */
export function conditionDiagnostics(
    branches: ConditionBranch[],
    fields: Record<string, ConditionField>,
    translate: (key: string) => string,
    registry: ApprovalConditionRegistry,
) {
    const issues: { path: string; message: string }[] = [];
    branches.forEach((branch, index) => {
        branch.groups.forEach((group, groupIndex) => {
            group.forEach((rule, row) => {
                const problem = conditionProblem(rule, fields, registry);
                if (problem && rule.field) {
                    const label = branch.label || `${translate('sw-approval-flow.node.condition')} ${index + 1}`;
                    const fieldLabel = conditionFieldLabel(rule.field, fields[rule.field], translate);
                    issues.push({
                        path: `/branches/${index}/groups/${groupIndex}/${row}`,
                        message: `${label} · ${fieldLabel} · ${translate(`sw-approval-flow.condition.${problem}`)}`,
                    });
                }
            });
        });
    });
    return issues;
}
