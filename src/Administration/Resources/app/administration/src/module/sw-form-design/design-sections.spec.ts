/** @sw-package framework */
import { placeDesignField } from './design-sections';
import type { FormDesign } from './form-layout';

describe('placing fields between form sections', () => {
    const toggle = { key: 'gate', label: 'Show notes', kind: 'boolean', required: true };
    const notes = {
        key: 'notes',
        label: 'Notes',
        kind: 'string',
        required: true,
        stacked: true,
        visibleWhen: { source: 'gate', equals: true },
    };
    const design: FormDesign = {
        name: 'Leave',
        rows: [[{ ...toggle, width: 2 }, notes]],
        sections: [
            { id: 'main', title: 'Main', rowCount: 1 },
            { id: 'extra', title: 'Extra', rowCount: 0 },
        ],
    };

    it('promotes the remaining field and keeps cross-section visibility references', () => {
        const result = placeDesignField(design, toggle, 'end', 'extra');
        expect(result.sections?.map((section) => section.rowCount)).toEqual([1, 1]);
        expect(result.rows).toEqual([[{ ...notes, stacked: undefined, width: 2 }], [toggle]]);
        expect(design.rows[0]).toHaveLength(2);
        expect(placeDesignField(result, toggle, { anchor: 'notes', edge: 'before' }, 'main').sections).toEqual(
            design.sections,
        );
    });

    it('keeps the draft when the destination no longer exists', () => {
        expect(placeDesignField(design, notes, { anchor: 'missing', edge: 'left' }, 'extra')).toBe(design);
    });
});
