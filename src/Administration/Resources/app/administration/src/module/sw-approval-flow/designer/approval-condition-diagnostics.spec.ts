/** @sw-package framework */
import { conditionProblem } from './approval-condition-diagnostics';
import type { ConditionField, ConditionRule } from './approval-condition.extension';

const fields: Record<string, ConditionField> = {
    amount: { type: 'integer', 'x-shopwell-condition': { operators: ['>='], currencyField: 'currency' } },
    currency: { type: 'string', 'x-shopwell-condition': { operators: ['='] } },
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
        [{}, undefined],
    ])('checks a saved comparison or unfinished draft %j', (rule, expected) => {
        expect(conditionProblem(rule, fields)).toBe(expected);
    });
});
