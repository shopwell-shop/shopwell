/** @sw-package framework */
import type { FormSection } from './form-sections';

/** @public */
export interface PublishedField {
    type?: string;
    title?: string;
    format?: string;
    minimum?: number;
    maximum?: number;
    maxLength?: number;
    enum?: unknown[];
    items?: {
        properties?: Record<string, PublishedField>;
        required?: string[];
        'x-shopwell-columns'?: string[];
        'x-shopwell-products'?: Record<string, [string, string]>;
    };
    'x-shopwell-control'?: string;
    'x-shopwell-show-total'?: boolean;
    'x-shopwell-label-snippet'?: string;
    'x-shopwell-placeholder'?: string;
    'x-shopwell-settings'?: Record<string, unknown>;
}

/** @private */
export interface PublishedSchema {
    properties?: Record<string, PublishedField>;
    required?: string[];
    'x-shopwell-sections'?: FormSection[];
    'x-shopwell-layout'?: string[][];
    'x-shopwell-stacked-fields'?: string[];
    'x-shopwell-column-widths'?: Record<string, number>;
    'x-shopwell-visibility'?: { field: string; source: string; equals: boolean | string; required: boolean }[];
}

/** @public */
export interface FormInputError {
    snippet: string;
    params: Record<string, string | number>;
}

/** @public */
export interface FormInput {
    getError?: (value: unknown) => FormInputError | undefined;
    component: string;
    props?: Record<string, unknown>;
    normalize?: (value: unknown) => unknown;
}

type InputFactory = (field: PublishedField) => FormInput | undefined;

function scalarInput(field: PublishedField): FormInput {
    const options = field.enum;
    if (options?.every((value) => typeof value === 'string' || typeof value === 'number')) {
        return {
            component: 'mt-select',
            props: { options: options.map((value) => ({ label: String(value), value })) },
        };
    }

    if (field.type === 'number' || field.type === 'integer') {
        return {
            component: 'mt-number-field',
            props: {
                numberType: field.type === 'integer' ? 'int' : 'float',
                digits: field.type === 'integer' ? 0 : 15,
                min: field.minimum,
                max: field.maximum,
                allowEmpty: true,
            },
        };
    }

    return {
        component: 'mt-text-field',
        props: { maxLength: field.maxLength, autocomplete: field.format === 'email' ? 'email' : undefined },
    };
}

/** @public */
export default class FormControlRegistry {
    private readonly readers = new Map<string, string>();

    private readonly inputs = new Map<string, InputFactory>([
        ['string', scalarInput],
        ['email', scalarInput],
        ['number', scalarInput],
        ['integer', scalarInput],
        ['boolean', () => ({ component: 'sw-boolean-select' })],
        [
            'date',
            () => ({
                component: 'mt-datepicker',
                props: { dateType: 'date', timeZone: 'UTC' },
                normalize: (value) => (typeof value === 'string' ? value.slice(0, 10) : value),
            }),
        ],
    ]);

    registerReader(control: string, component: string): void {
        if (this.readers.has(control)) {
            throw new Error(`Form control reader already registered: ${control}`);
        }

        this.readers.set(control, component);
    }

    getReader(control: string): string | undefined {
        return this.readers.get(control);
    }

    registerInput(control: string, factory: InputFactory): void {
        if (this.inputs.has(control)) {
            throw new Error(`Form control input already registered: ${control}`);
        }

        this.inputs.set(control, factory);
    }

    getInput(field: PublishedField): FormInput | undefined {
        const kind = field['x-shopwell-control'];
        if (kind) {
            return this.inputs.get(kind)?.(field);
        }

        const factory = this.inputs.get(field.format ?? '') ?? this.inputs.get(field.type ?? '');

        return factory?.(field);
    }
}

/** @private */
export function groupFormColumns<T>(row: T[], continuesColumn: (field: T) => boolean): T[][] {
    const columns: T[][] = [];
    for (const field of row) {
        const previous = columns.at(-1);
        if (previous && continuesColumn(field)) {
            previous.push(field);
        } else {
            columns.push([field]);
        }
    }
    return columns;
}

/** @private */
export function visibleFormColumns(schema: PublishedSchema, hidden: Set<string>, rows = formRows(schema)) {
    const stacked = new Set(schema['x-shopwell-stacked-fields']);
    return rows
        .map((row) =>
            groupFormColumns(row, (key) => stacked.has(key))
                .map((column) => ({
                    key: column[0],
                    width: schema['x-shopwell-column-widths']?.[column[0]],
                    fields: column.filter((key) => !hidden.has(key)),
                }))
                .filter((column) => column.fields.length),
        )
        .filter((row) => row.length);
}

/** @private */
export function formColumnWeights(widths: (number | undefined)[]): number[] {
    const weights = widths.map((width) => width ?? 1);
    // Flex factors below one can leave unused space after a sibling is hidden.
    const smallest = Math.min(...weights);
    return weights.map((weight) => weight / smallest);
}

/** @private */
export function formRows(schema: PublishedSchema, hidden: Iterable<string> = []): string[][] {
    const remaining = new Set(Object.keys(schema.properties ?? {}));
    for (const key of hidden) {
        remaining.delete(key);
    }
    const rows = (schema['x-shopwell-layout'] ?? [])
        .map((row) => row.filter((key) => remaining.delete(key)))
        .filter((row) => row.length > 0);

    return [...rows, ...Array.from(remaining, (key) => [key])];
}

/** @private */
export function evaluateForm(schema: PublishedSchema, answers: Record<string, unknown>) {
    const hidden = new Set<string>();
    const required = new Set(schema.required);
    for (const rule of schema['x-shopwell-visibility'] ?? []) {
        if (hidden.has(rule.source) || answers[rule.source] !== rule.equals) {
            hidden.add(rule.field);
        } else if (rule.required) {
            required.add(rule.field);
        }
    }

    return { hidden, required };
}
