/** @sw-package framework */

/** @private */
export interface FormField {
    key: string;
    label: string;
    kind: string;
    required: boolean;
    placeholder?: string;
    settings?: Record<string, unknown>;
}

/** @private */
export interface FormDesign {
    name: string;
    rows: FormField[][];
}

type Position = { row: number; column: number };

/** @private */
export function locateField(rows: FormField[][], key: string): Position | null {
    for (const [row, fields] of rows.entries()) {
        const column = fields.findIndex((field) => field.key === key);
        if (column >= 0) {
            return { row, column };
        }
    }

    return null;
}

/** @private */
export type LayoutAction = 'earlier' | 'later' | 'join' | 'split' | 'remove';

/** @private */
export function layoutActions(rows: FormField[][], { row, column }: Position): LayoutAction[] {
    const fields = rows[row];
    const actions: LayoutAction[] = [];
    if (row > 0 || column > 0) {
        actions.push('earlier');
    }
    if (row < rows.length - 1 || column < fields.length - 1) {
        actions.push('later');
    }
    if (row > 0 && rows[row - 1].length === 1 && fields.length === 1) {
        actions.push('join');
    }
    if (fields.length > 1) {
        actions.push('split');
    }

    return [...actions, 'remove'];
}

/** @private */
export function changeLayout(rows: FormField[][], position: Position, action: LayoutAction): FormField[][] {
    if (!layoutActions(rows, position).includes(action)) {
        return rows;
    }
    const result = rows.map((fields) => [...fields]);
    const { row, column } = position;
    const fields = result[row];

    if (action === 'earlier' || action === 'later') {
        const delta = action === 'earlier' ? -1 : 1;
        const neighbor = column + delta;
        if (neighbor >= 0 && neighbor < fields.length) {
            [fields[column], fields[neighbor]] = [fields[neighbor], fields[column]];
        } else {
            const target = result[row + delta];
            const index = delta < 0 ? target.length - 1 : 0;
            [fields[column], target[index]] = [target[index], fields[column]];
        }
        return result;
    }

    const [field] = fields.splice(column, 1);
    if (action === 'join') {
        result[row - 1].push(field);
    } else if (action === 'split') {
        result.splice(column === 0 ? row : row + 1, 0, [field]);
    }

    return result.filter((group) => group.length);
}

/** @private */
export function moveField(rows: FormField[][], source: string, target: string): FormField[][] {
    const fields = rows.flat();
    const from = fields.findIndex((field) => field.key === source);
    const to = fields.findIndex((field) => field.key === target);
    if (from < 0 || to < 0 || from === to) {
        return rows;
    }

    const [field] = fields.splice(from, 1);
    fields.splice(to, 0, field);

    // Moving a field changes the reading order while retaining the authored column widths.
    let offset = 0;
    return rows.map((row) => {
        const group = fields.slice(offset, offset + row.length);
        offset += row.length;
        return group;
    });
}
