/** @sw-package framework */
import type ApprovalConditionRegistry from './approval-condition-registry';
import type { ConditionField, ConditionRule } from './approval-condition.extension';

/** @private */
export const sumComparisons = [
    { value: '=', label: '=' },
    { value: '!=', label: '≠' },
    { value: '<', label: '<' },
    { value: '<=', label: '≤' },
    { value: '>', label: '>' },
    { value: '>=', label: '≥' },
];

/** @private */
export function numericColumns(field: ConditionField) {
    const items = field.items;
    if (field.type !== 'array' || items?.type !== 'object') {
        return [];
    }
    return (items['x-shopwell-columns'] ?? []).flatMap((value) => {
        const column = items.properties?.[value];
        return column && (column.type === 'number' || column.type === 'integer')
            ? [{ value, label: column.title ?? value }]
            : [];
    });
}

function sumOperand(value: ConditionRule['value']) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** @private */
export function registerColumnSum(registry: ApprovalConditionRegistry) {
    registry.register('columnSum', {
        label: (translate) => translate('sw-approval-flow.condition.columnSum'),
        supports: (field) => numericColumns(field).length > 0,
        valueComponent: 'sw-approval-flow-column-sum',
        valueProblem(value, field) {
            const { column, threshold, comparison } = sumOperand(value);
            if (!numericColumns(field).some((option) => option.value === column)) {
                return 'chooseNumericColumn';
            }
            if (
                !sumComparisons.some((option) => option.value === comparison) ||
                typeof threshold !== 'number' ||
                !Number.isFinite(threshold) ||
                Math.abs(threshold) > Number.MAX_SAFE_INTEGER
            ) {
                return 'chooseThreshold';
            }
            return undefined;
        },
        describeValue(value, field) {
            const { column, comparison, threshold } = sumOperand(value);
            const name = numericColumns(field).find((option) => option.value === column)?.label;
            const symbol = sumComparisons.find((option) => option.value === comparison)?.label;
            return name && symbol && typeof threshold === 'number' ? `${name} ${symbol} ${threshold}` : '';
        },
    });
}
