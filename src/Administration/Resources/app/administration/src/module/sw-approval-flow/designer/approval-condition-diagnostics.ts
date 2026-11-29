/** @sw-package framework */
import type { ConditionBranch, ConditionField, ConditionRule } from './approval-condition.extension';

/** @private */
export function conditionProblem(rule: ConditionRule, fields: Record<string, ConditionField>): string | undefined {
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
    return valueProblem(rule.value, field);
}

function valueProblem(value: ConditionRule['value'], field: ConditionField): string | undefined {
    if (value === undefined) {
        return undefined;
    }
    if (typeof value === 'boolean') {
        return field.type === 'boolean' ? undefined : 'valueTypeChanged';
    }
    if (field.options) {
        return field.options.some((option) => option.value === value) ? undefined : 'optionUnavailable';
    }
    if (field.format === 'date') {
        return isCalendarDate(value) ? undefined : 'invalidDate';
    }
    if (typeof value === 'string') {
        return field.type === 'string' ? undefined : 'valueTypeChanged';
    }
    return field.type === 'number' || (field.type === 'integer' && Number.isSafeInteger(value))
        ? undefined
        : 'valueTypeChanged';
}

function isCalendarDate(value: ConditionRule['value']): boolean {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
        return false;
    }
    const day = new Date(value);
    return Number.isFinite(day.getTime()) && day.toISOString().startsWith(value);
}

/** @private */
export function conditionDiagnostics(
    branches: ConditionBranch[],
    fields: Record<string, ConditionField>,
    translate: (key: string) => string,
) {
    const issues: { path: string; message: string }[] = [];
    branches.forEach((branch, index) => {
        branch.groups.forEach((group, groupIndex) => {
            group.forEach((rule, row) => {
                const problem = conditionProblem(rule, fields);
                if (problem) {
                    const label = branch.label || `${translate('sw-approval-flow.node.condition')} ${index + 1}`;
                    issues.push({
                        path: `/branches/${index}/groups/${groupIndex}/${row}`,
                        message: `${label} · ${rule.field} · ${translate(`sw-approval-flow.condition.${problem}`)}`,
                    });
                }
            });
        });
    });
    return issues;
}
