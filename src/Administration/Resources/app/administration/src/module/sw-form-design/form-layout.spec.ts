/** @sw-package framework */
import { changeLayout, layoutActions, locateField, moveField } from './form-layout';

const rows = ['amount', 'currency', 'notes'].map((key) => [{ key, kind: 'string', label: key, required: true }]);

describe('form design layout', () => {
    it('joins and separates fields without changing their keys or the original rows', () => {
        const joined = changeLayout(rows, { row: 1, column: 0 }, 'join');
        expect(joined).toEqual([[rows[0][0], rows[1][0]], rows[2]]);
        expect(locateField(joined, 'currency')).toEqual({ row: 0, column: 1 });
        expect(changeLayout(joined, { row: 0, column: 1 }, 'split')).toEqual(rows);
        expect(rows).toHaveLength(3);
    });

    it('keeps row sizes when dragging an existing field across rows', () => {
        const paired = [[rows[0][0], rows[1][0]], rows[2]];
        expect(moveField(paired, 'notes', 'amount')).toEqual([
            [rows[2][0], rows[0][0]],
            [rows[1][0]],
        ]);
        expect(paired.flat().map((field) => field.key)).toEqual(['amount', 'currency', 'notes']);
    });

    it('reorders across row boundaries and removes an empty row', () => {
        const moved = changeLayout(rows, { row: 1, column: 0 }, 'earlier');
        expect(moved).toEqual([rows[1], rows[0], rows[2]]);
        expect(changeLayout(moved, { row: 0, column: 0 }, 'remove')).toEqual([rows[0], rows[2]]);
        expect(layoutActions(moved, { row: 0, column: 0 })).not.toContain('earlier');
    });
});
