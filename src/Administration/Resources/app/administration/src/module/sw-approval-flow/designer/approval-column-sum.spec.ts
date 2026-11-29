/** @sw-package framework */
import { createConditionRegistry } from './approval-condition-registry';
import type { ConditionField } from './approval-condition.extension';

describe('line item totals in condition rules', () => {
    const registry = createConditionRegistry();
    const operator = registry.get('columnSum')!;
    const field: ConditionField = {
        type: 'array',
        items: {
            type: 'object',
            'x-shopwell-columns': ['amount', 'purpose'],
            properties: { purpose: { type: 'string', title: 'Purpose' }, amount: { type: 'number', title: 'Amount' } },
        },
    };

    it('offers a total for numeric columns and keeps the stored column key when its label changes', () => {
        const value = { column: 'amount', comparison: '>=', threshold: 0 };
        expect(registry.available(field)).toContain('columnSum');
        expect(operator.valueProblem?.(value, field)).toBeUndefined();
        expect(operator.describeValue?.(value, field)).toBe('Amount ≥ 0');
        const renamed = { ...field, items: { ...field.items, properties: { amount: { type: 'integer', title: 'Cost' } } } };
        expect(operator.describeValue?.(value, renamed)).toBe('Cost ≥ 0');
        expect(operator.valueProblem?.({ ...value, column: 'purpose' }, field)).toBe('chooseNumericColumn');
        expect(operator.valueProblem?.({ ...value, column: 'removed' }, field)).toBe('chooseNumericColumn');
        expect(operator.valueProblem?.({ ...value, threshold: '100' }, field)).toBe('chooseThreshold');
        expect(registry.available({ type: 'array', items: { type: 'string' } })).not.toContain('columnSum');
    });
});
