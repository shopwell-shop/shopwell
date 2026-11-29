/** @sw-package framework */
import { sectionRows } from 'src/app/service/form-sections';
import { detachField, placeField, type FormDesign, type FormField, type FieldPlacement } from './form-layout';

type DesignSection = { id: string; title: string; rows: FormField[][] };

/** @private */
export function withSections(design: FormDesign, sections: DesignSection[]): FormDesign {
    const rows = sections.flatMap((section) => section.rows);
    if (!sections.some((section) => section.id)) {
        const result = { ...design, rows };
        delete result.sections;
        return result;
    }
    return {
        ...design,
        rows,
        sections: sections.map(({ id, title, rows: content }) => ({ id, title, rowCount: content.length })),
    };
}

/** @private */
export function placeDesignField(design: FormDesign, field: FormField, target: FieldPlacement | 'end', sectionId: string) {
    const sections = sectionRows(design.rows, design.sections);
    const destination = sections.find((section) => section.id === sectionId);
    if (!destination) {
        return design;
    }

    const source = sections.find((section) => section.rows.some((row) => row.some((item) => item.key === field.key)));
    if (source && source !== destination) {
        const detached = detachField(source.rows, field);
        source.rows = detached.rows;
        field = detached.field;
    }
    const rows = placeField(destination.rows, field, target);
    if (rows === destination.rows) {
        return design;
    }
    destination.rows = rows;
    return withSections(design, sections);
}
