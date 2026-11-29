/** @sw-package framework */
import FormControlRegistry, { formRows, visibleFormColumns } from './form-control-registry';

describe('published form inputs', () => {
    it('preserves the width of a hidden column head and removes a fully hidden column', () => {
        const schema = {
            properties: { a: {}, b: {}, c: {}, d: {} },
            'x-shopwell-layout': [
                [
                    'a',
                    'b',
                    'c',
                    'd',
                ],
            ],
            'x-shopwell-column-widths': { b: 2 },
            'x-shopwell-stacked-fields': ['c'],
        };
        expect(visibleFormColumns(schema, new Set(['a', 'b']))).toEqual([
            [
                { key: 'b', width: 2, fields: ['c'] },
                { key: 'd', fields: ['d'] },
            ],
        ]);
    });

    it('uses the published row order and keeps fields outside the layout editable', () => {
        expect(
            formRows({
                properties: { reason: {}, amount: {}, currency: {}, note: {} },
                'x-shopwell-layout': [['amount', 'currency'], ['amount', 'unknown'], ['reason']],
            }),
        ).toEqual([['amount', 'currency'], ['reason'], ['note']]);
    });

    it('resolves registered inputs using the settings of the published field', () => {
        const inputs = new FormControlRegistry();
        inputs.registerInput('org:team', (field) => ({ component: 'org-team-select', props: field['x-shopwell-settings'] }));
        expect(
            inputs.getInput({
                type: 'object',
                'x-shopwell-control': 'org:team',
                'x-shopwell-settings': { scope: 'department' },
            }),
        ).toEqual({ component: 'org-team-select', props: { scope: 'department' } });
        expect(inputs.getInput({ type: 'string', format: 'date' })?.normalize?.('2026-11-28T00:00:00.000Z')).toBe(
            '2026-11-28',
        );
        expect(inputs.getInput({ type: 'string', enum: ['A', 'B'] })?.component).toBe('mt-select');
    });
});
