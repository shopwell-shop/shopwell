/** @sw-package framework */

/** @private */
export interface FormField {
    key: string;
    label: string;
    kind: string;
    required: boolean;
    visibleWhen?: { source: string; equals: boolean };
    placeholder?: string;
    settings?: Record<string, unknown>;
}

/** @private */
export interface FormDesign {
    name: string;
    rows: FormField[][];
}

/** @private */
export function visibilitySources(fields: FormField[], target: string, isBoolean: (field: FormField) => boolean) {
    const byKey = new Map(fields.map((field) => [field.key, field]));

    return fields.filter((field) => {
        if (!isBoolean(field)) {
            return false;
        }

        const visited = new Set([target]);
        let source: FormField | undefined = field;
        while (source) {
            if (visited.has(source.key)) {
                return false;
            }
            visited.add(source.key);
            source = source.visibleWhen && byKey.get(source.visibleWhen.source);
        }

        return true;
    });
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

    const referenced = rows.some((group) => group.some((field) => field.visibleWhen?.source === fields[column].key));

    return referenced ? actions : [...actions, 'remove'];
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
export type FieldPlacement = { anchor: string; edge: 'above' | 'below' | 'left' | 'right' };

/** @private */
export function placeField(rows: FormField[][], field: FormField, placement: FieldPlacement | 'end'): FormField[][] {
    if (placement !== 'end' && placement.anchor === field.key) {
        return rows;
    }

    const next = rows.map((row) => row.filter((item) => item.key !== field.key)).filter((row) => row.length);
    if (placement === 'end') {
        next.push([field]);
    } else {
        const position = locateField(next, placement.anchor);
        if (!position) {
            return rows;
        }
        const { row } = position;
        switch (placement.edge) {
            case 'above':
                next.splice(row, 0, [field]);
                break;
            case 'below':
                next.splice(row + 1, 0, [field]);
                break;
            case 'left':
            case 'right':
                if (next[row].length !== 1) {
                    return rows;
                }
                next[row].splice(placement.edge === 'left' ? 0 : 1, 0, field);
                break;
        }
    }

    const unchanged =
        rows.length === next.length &&
        rows.every(
            (row, index) => row.length === next[index].length && row.every((item, column) => item === next[index][column]),
        );

    return unchanged ? rows : next;
}
