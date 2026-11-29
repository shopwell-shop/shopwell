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
    if (field.options) {
        return field.options.some((option) => option.value === value) ? undefined : 'optionUnavailable';
    }
    if ((typeof value === 'string' ? 'string' : 'integer') !== field.type) {
        return 'valueTypeChanged';
    }
    return undefined;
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
