/** @sw-package framework */

/** @private */
export interface FormSection {
    id: string;
    title: string;
    rowCount: number;
}

/** @private */
export function sectionRows<T>(rows: T[], sections?: FormSection[]) {
    if (!sections?.length) {
        return [{ id: '', title: '', rows }];
    }
    let start = 0;
    return sections.map(({ id, title, rowCount }) => {
        const content = rows.slice(start, start + rowCount);
        start += rowCount;
        return { id, title, rows: content };
    });
}
