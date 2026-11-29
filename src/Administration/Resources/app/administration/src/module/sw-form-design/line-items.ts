/** @sw-package framework */
import type FormControlRegistry from 'src/app/service/form-control-registry';
import type { FormInput, FormInputError } from 'src/app/service/form-control-registry';

/** @private */
export interface LineItemColumn {
    key: string;
    kind: string;
    label: string;
    required: boolean;
    showTotal?: boolean;
}

/** @private */
export interface LineItemInputColumn {
    key: string;
    label: string;
    required: boolean;
    input: FormInput;
    showTotal?: boolean;
}

/** @private */
export function lineItemColumns(settings?: Record<string, unknown>): LineItemColumn[] {
    return (settings?.columns as LineItemColumn[] | undefined) ?? [];
}

/** @private */
export function registerLineItems(controls: FormControlRegistry): void {
    controls.registerReader('lineItems', 'sw-form-design-line-items-reader');
    controls.registerInput('lineItems', (field) => {
        const items = field.items;
        if (!items?.properties || !items['x-shopwell-columns']?.length) {
            return undefined;
        }
        const columns: LineItemInputColumn[] = [];
        for (const key of items['x-shopwell-columns']) {
            const property = items.properties[key];
            const input = property && controls.getInput(property);
            if (!input) {
                return undefined;
            }
            columns.push({
                key,
                label: property.title ?? key,
                required: items.required?.includes(key) ?? false,
                showTotal: property['x-shopwell-show-total'],
                input,
            });
        }
        return {
            component: 'sw-form-design-line-items-input',
            props: { columns },
            normalize: (rows) => (Array.isArray(rows) && rows.length === 0 ? undefined : rows),
            getError: (value) => validateRows(value, columns),
        };
    });
}

function validateRows(value: unknown, columns: LineItemInputColumn[]): FormInputError | undefined {
    if (!Array.isArray(value)) {
        return undefined;
    }
    const rows: unknown[] = value;
    for (const [index, row] of rows.entries()) {
        if (row === null || typeof row !== 'object' || !Object.keys(row).length) {
            return { snippet: 'sw-form-design.lineItems.emptyRow', params: { number: index + 1 } };
        }
        const missing = columns.find((column) => column.required && !Object.hasOwn(row, column.key));
        if (missing) {
            return { snippet: 'sw-form-design.lineItems.missing', params: { number: index + 1, name: missing.label } };
        }
        for (const column of columns) {
            const error = column.input.getError?.(Reflect.get(row, column.key));
            if (error) {
                return error;
            }
        }
    }
    return undefined;
}
