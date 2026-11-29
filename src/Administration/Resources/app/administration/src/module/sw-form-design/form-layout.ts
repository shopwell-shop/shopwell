/** @sw-package framework */
import type { FormSection } from 'src/app/service/form-sections';
import { groupFormColumns } from 'src/app/service/form-control-registry';

/** @private */
export interface FormField {
    key: string;
    label: string;
    kind: string;
    required: boolean;
    visibleWhen?: { source: string; equals: boolean | string };
    width?: number;
    stacked?: boolean;
    placeholder?: string;
    settings?: Record<string, unknown>;
}

/** @private */
export interface FormDesign {
    name: string;
    sections?: FormSection[];
    rows: FormField[][];
}

/** @private */
export function visibilitySources(fields: FormField[], target: string) {
    const byKey = new Map(fields.map((field) => [field.key, field]));

    return fields.filter((field) => {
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

type Position = { row: number; index: number };

/** @private */
export function locateField(rows: FormField[][], key: string): Position | null {
    for (const [row, fields] of rows.entries()) {
        const index = fields.findIndex((field) => field.key === key);
        if (index >= 0) {
            return { row, index };
        }
    }

    return null;
}

/** @private */
export type LayoutAction = 'earlier' | 'later' | 'remove';

/** @private */
export function layoutActions(rows: FormField[][], { row, index }: Position): LayoutAction[] {
    const fields = rows[row];
    const actions: LayoutAction[] = [];
    if (row > 0 || index > 0) {
        actions.push('earlier');
    }
    if (row < rows.length - 1 || index < fields.length - 1) {
        actions.push('later');
    }
    const referenced = rows.some((group) => group.some((field) => field.visibleWhen?.source === fields[index].key));

    return referenced ? actions : [...actions, 'remove'];
}

type Column = { fields: FormField[]; width: number };

/** @private */
export function rowColumns(row: FormField[]): Column[] {
    return groupFormColumns(row, (field) => !!field.stacked).map((fields) => ({ fields, width: fields[0].width ?? 1 }));
}

function writeColumn({ fields, width }: Column): FormField[] {
    return fields.map((field, index) => {
        const stacked = index > 0;
        const weight = stacked ? 1 : width;
        if (!!field.stacked === stacked && (field.width ?? 1) === weight) {
            return field;
        }

        const result = { ...field };
        delete result.stacked;
        delete result.width;
        if (stacked) {
            result.stacked = true;
        } else if (weight !== 1) {
            result.width = weight;
        }
        return result;
    });
}

/** @private */
export function applyRowLayout(row: FormField[], sizes: number[], widths: number[]): FormField[] {
    let offset = 0;
    return sizes.flatMap((size, index) => {
        const fields = row.slice(offset, offset + size);
        offset += size;
        return writeColumn({ fields, width: widths[index] });
    });
}

function findCell(rows: Column[][], key: string) {
    for (const [row, columns] of rows.entries()) {
        for (const [column, group] of columns.entries()) {
            const index = group.fields.findIndex((field) => field.key === key);
            if (index >= 0) {
                return { row, column, group, index };
            }
        }
    }
    return null;
}

function writeRows(columns: Column[][], original: FormField[][]): FormField[][] {
    const rows = columns.map((row) => row.flatMap(writeColumn)).filter((row) => row.length);
    const unchanged =
        rows.length === original.length &&
        rows.every((row, i) => row.length === original[i].length && row.every((field, j) => field === original[i][j]));
    return unchanged ? original : rows;
}

/** @private */
export function changeLayout(rows: FormField[][], position: Position, action: LayoutAction): FormField[][] {
    if (!layoutActions(rows, position).includes(action)) {
        return rows;
    }
    const { row, index } = position;
    const columns = rows.map(rowColumns);
    const cells = columns.map((groups) => groups.flatMap((group) => group.fields.map((_, offset) => ({ group, offset }))));
    const cell = cells[row][index];
    if (action === 'remove') {
        cell.group.fields.splice(cell.offset, 1);
    } else {
        const ordered = cells.flat();
        const neighbor = ordered[ordered.indexOf(cell) + (action === 'earlier' ? -1 : 1)];
        const field = cell.group.fields[cell.offset];
        cell.group.fields[cell.offset] = neighbor.group.fields[neighbor.offset];
        neighbor.group.fields[neighbor.offset] = field;
    }
    return writeRows(columns, rows);
}

/** @private */
export type FieldPlacement = { anchor: string; edge: 'above' | 'below' | 'left' | 'right' | 'before' | 'after' };

function takeField(columns: Column[][], field: FormField): Column {
    const source = findCell(columns, field.key);
    const width = source?.group.fields.length === 1 ? source.group.width : source ? 1 : (field.width ?? 1);
    source?.group.fields.splice(source.index, 1);
    return { fields: [field], width };
}

/** @private */
export function detachField(rows: FormField[][], field: FormField) {
    const columns = rows.map(rowColumns);
    const [detached] = writeColumn(takeField(columns, field));
    return { rows: writeRows(columns, rows), field: detached };
}

/** @private */
export function placeField(rows: FormField[][], field: FormField, placement: FieldPlacement | 'end'): FormField[][] {
    if (placement !== 'end' && placement.anchor === field.key) {
        return rows;
    }

    const columns = rows.map(rowColumns);
    const detached = takeField(columns, field);
    if (placement === 'end') {
        columns.push([detached]);
    } else {
        const target = findCell(columns, placement.anchor);
        if (!target) {
            return rows;
        }
        switch (placement.edge) {
            case 'above':
            case 'below':
                columns.splice(target.row + Number(placement.edge === 'below'), 0, [detached]);
                break;
            case 'left':
            case 'right':
                columns[target.row].splice(target.column + Number(placement.edge === 'right'), 0, detached);
                break;
            case 'before':
            case 'after':
                target.group.fields.splice(target.index + Number(placement.edge === 'after'), 0, field);
                break;
        }
    }
    return writeRows(columns, rows);
}
