/** @sw-package framework */
import { createConditionRegistry } from './approval-condition-registry';
import { conditionDiagnostics, conditionProblem } from './approval-condition-diagnostics';
import type { ConditionField, ConditionRule } from './approval-condition.extension';

const fields: Record<string, ConditionField> = {
    amount: { type: 'integer', 'x-shopwell-condition': { operators: ['>='], currencyField: 'currency' } },
    currency: { type: 'string', 'x-shopwell-condition': { operators: ['='] } },
    departure: { type: 'string', format: 'date', 'x-shopwell-condition': { operators: ['on'] } },
    memo: { type: 'string' },
};

describe('condition diagnostics for the selected business form', () => {
    it('names the selected form field in a branch diagnostic', () => {
        const field = 'field_abc';
        const branches = [{ id: 'finance', label: 'Finance', groups: [[{ field, operator: 'columnSum' }]] }];
        const schema = {
            [field]: {
                type: 'array' as const,
                title: 'Purchase items',
                'x-shopwell-condition': { operators: ['columnSum'] },
            },
        };
        const [issue] = conditionDiagnostics(branches, schema, (key) => key, createConditionRegistry());
        expect(issue.message).toContain('Finance · Purchase items ·');
        expect(issue.path).toBe('/branches/0/groups/0/0');
    });

    it.each<[ConditionRule, string | undefined]>([
        [{ field: 'memo' }, 'fieldUnavailable'],
        [{ field: 'amount', currencyField: 'unit' }, 'currencyChanged'],
        [{ field: 'currency', operator: '>=' }, 'operatorUnavailable'],
        [{ field: 'currency', operator: '=', value: 10 }, 'valueTypeChanged'],
        [{ field: 'currency', operator: '=', value: 'CNY' }, undefined],
        [{ field: 'amount', currencyField: 'currency' }, undefined],
        [{ field: 'departure', operator: 'on', value: '2028-02-29' }, undefined],
        [{ field: 'departure', operator: 'on', value: '2027-02-29' }, 'invalidDate'],
        [{ field: 'departure', operator: 'on', value: '2028-02-29T00:00:00Z' }, 'invalidDate'],
        [{}, undefined],
    ])('checks a saved comparison or unfinished draft %j', (rule, expected) => {
        expect(conditionProblem(rule, fields, createConditionRegistry())).toBe(expected);
    });
});
