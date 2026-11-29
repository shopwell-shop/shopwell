/** @sw-package framework */
import { createConditionRegistry } from './approval-condition-registry';
import { conditionProblem } from './approval-condition-diagnostics';
import type { ConditionField, ConditionRule } from './approval-condition.extension';

const fields: Record<string, ConditionField> = {
    amount: { type: 'integer', 'x-shopwell-condition': { operators: ['>='], currencyField: 'currency' } },
    currency: { type: 'string', 'x-shopwell-condition': { operators: ['='] } },
    departure: { type: 'string', format: 'date', 'x-shopwell-condition': { operators: ['on'] } },
    memo: { type: 'string' },
};

describe('condition diagnostics for the selected business form', () => {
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
