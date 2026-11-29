/** @sw-package framework */
import { changeLayout, layoutActions, locateField, placeField, visibilitySources } from './form-layout';

const rows = ['amount', 'currency', 'notes'].map((key) => [{ key, kind: 'string', label: key, required: true }]);

describe('form design layout', () => {
    it('excludes dependent fields as condition sources and protects a referenced source from removal', () => {
        const root = rows[0][0];
        const child = { ...rows[1][0], visibleWhen: { source: root.key, equals: false } };
        const leaf = { ...rows[2][0], visibleWhen: { source: child.key, equals: true } };
        const fields = [leaf, child, root];
        expect(visibilitySources(fields, root.key)).toEqual([]);
        expect(visibilitySources(fields, child.key)).toEqual([root]);
        expect(layoutActions([fields], { row: 0, index: 2 })).not.toContain('remove');
        expect(layoutActions([fields], { row: 0, index: 0 })).toContain('remove');
    });

    it('joins and separates fields without changing their keys or the original rows', () => {
        const joined = placeField(rows, rows[1][0], { anchor: 'amount', edge: 'right' });
        expect(joined).toEqual([[rows[0][0], rows[1][0]], rows[2]]);
        expect(locateField(joined, 'currency')).toEqual({ row: 0, index: 1 });
        expect(placeField(joined, rows[1][0], { anchor: 'amount', edge: 'below' })).toEqual(rows);
        expect(rows).toHaveLength(3);
    });

    it('copies controls above or below a row and to the end of an empty form', () => {
        const newField = { ...rows[0][0], key: 'email' };
        expect(placeField([], newField, 'end')).toEqual([[newField]]);
        const pair = [rows[0][0], rows[1][0]];
        expect(placeField([pair], newField, { anchor: 'currency', edge: 'above' })).toEqual([[newField], pair]);
        expect(placeField([pair], newField, { anchor: 'amount', edge: 'below' })).toEqual([pair, [newField]]);
    });

    it('moves a field into either column, swaps columns and splits a row without changing field data', () => {
        const [amount, currency, notes] = rows.flat();
        const paired = placeField(rows, notes, { anchor: 'amount', edge: 'left' });
        expect(paired).toEqual([[notes, amount], [currency]]);
        const swapped = placeField(paired, notes, { anchor: 'amount', edge: 'right' });
        expect(swapped).toEqual([[amount, notes], [currency]]);
        expect(placeField(swapped, notes, 'end')).toEqual(rows);
        expect(placeField(paired, currency, { anchor: 'amount', edge: 'right' })).toEqual([[notes, amount, currency]]);
        expect(placeField(paired, currency, { anchor: 'notes', edge: 'right' })).toEqual([[notes, currency, amount]]);
        expect(placeField(rows, amount, { anchor: 'currency', edge: 'left' })).toEqual([[amount, currency], [notes]]);
        expect(placeField(rows, amount, { anchor: 'currency', edge: 'above' })).toBe(rows);
        expect(placeField(rows, amount, { anchor: 'amount', edge: 'below' })).toBe(rows);
    });

    it('moves a column head while keeping the width and order of its remaining fields', () => {
        const [amount, currency, notes] = rows.flat();
        const stacked = placeField([[amount, { ...currency, width: 2 }]], notes, { anchor: 'currency', edge: 'after' });
        expect(stacked[0][2]).toEqual({ ...notes, stacked: true });
        expect(placeField(stacked, stacked[0][1], 'end')).toEqual([[amount, { ...notes, width: 2 }], [currency]]);
        expect(changeLayout(stacked, { row: 0, index: 1 }, 'remove')).toEqual([[amount, { ...notes, width: 2 }]]);
        expect(placeField(stacked, stacked[0][2], { anchor: 'currency', edge: 'right' })).toEqual([
            [amount, { ...currency, width: 2 }, notes],
        ]);
    });

    it('reorders across row boundaries and removes an empty row', () => {
        const moved = changeLayout(rows, { row: 1, index: 0 }, 'earlier');
        expect(moved).toEqual([rows[1], rows[0], rows[2]]);
        expect(changeLayout(moved, { row: 0, index: 0 }, 'remove')).toEqual([rows[0], rows[2]]);
        expect(layoutActions(moved, { row: 0, index: 0 })).not.toContain('earlier');
    });
});
