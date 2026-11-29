/** @sw-package framework */
import { registerColumnSum } from './approval-column-sum';
import type { ConditionField, ConditionRule } from './approval-condition.extension';

type Translate = (key: string) => string;

/** @public */
export type ConditionOperatorPresentation = {
    supports: (field: ConditionField) => boolean;
    label: (translate: Translate) => string;
    requiresValue?: boolean;
    multiple?: boolean;
    valueComponent?: string;
    describeValue?: (value: ConditionRule['value'], field: ConditionField) => string;
    valueProblem?: (value: ConditionRule['value'], field: ConditionField) => string | undefined;
};

/** @public */
export default class ApprovalConditionRegistry {
    private readonly operators = new Map<string, ConditionOperatorPresentation>();

    register(name: string, presentation: ConditionOperatorPresentation): void {
        if (this.operators.has(name)) {
            throw new Error(`Approval condition operator already registered: ${name}`);
        }
        this.operators.set(name, presentation);
    }

    get(name?: string): ConditionOperatorPresentation | undefined {
        return name ? this.operators.get(name) : undefined;
    }

    available(field: ConditionField): string[] {
        const names = field['x-shopwell-condition']?.operators ?? Array.from(this.operators.keys());
        return names.filter((name) => this.get(name)?.supports(field));
    }
}

function choiceSetProblem(value: ConditionRule['value'], field: ConditionField): string | undefined {
    if (value === undefined || (Array.isArray(value) && value.length === 0)) {
        return 'chooseOptions';
    }
    if (!Array.isArray(value) || new Set(value).size !== value.length) {
        return 'valueTypeChanged';
    }
    const options = new Set(field.options?.map((option) => option.value));
    return value.every((id) => options.has(id)) ? undefined : 'optionUnavailable';
}

function dateProblem(value: ConditionRule['value']): string | undefined {
    if (value === undefined) {
        return undefined;
    }
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
        return 'invalidDate';
    }
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? undefined : 'invalidDate';
}

/** @private */
export function createConditionRegistry(): ApprovalConditionRegistry {
    const registry = new ApprovalConditionRegistry();
    const symbols = { '=': '=', '!=': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥' };
    for (const [name, symbol] of Object.entries(symbols)) {
        registry.register(name, {
            label: () => symbol,
            supports(field) {
                if (field.type === 'boolean') {
                    return name === '=';
                }
                if (field.type === 'string') {
                    return !!field['x-shopwell-condition'] && (name === '=' || name === '!=');
                }
                return field.type === 'number' || field.type === 'integer';
            },
        });
    }
    for (const name of ['selected', 'notSelected']) {
        registry.register(name, {
            label: (translate) => translate(`sw-approval-flow.condition.${name}`),
            supports: (field) => !!field.options,
        });
    }
    for (const name of ['containsAny', 'containsAll']) {
        registry.register(name, {
            label: (translate) => translate(`sw-approval-flow.condition.${name}`),
            supports: (field) => field.type === 'array' && !!field.options,
            multiple: true,
            valueProblem: choiceSetProblem,
        });
    }
    for (const name of ['before', 'on', 'after']) {
        registry.register(name, {
            label: (translate) => translate(`sw-approval-flow.condition.${name}`),
            supports: (field) =>
                field.type === 'string' && field.format === 'date' && (!field.options || !!field['x-shopwell-condition']),
            valueProblem: dateProblem,
        });
    }
    registerColumnSum(registry);
    for (const name of ['filled', 'notFilled']) {
        registry.register(name, {
            label: (translate) => translate(`sw-approval-flow.condition.${name}`),
            supports: (field) => !field['x-shopwell-condition']?.currencyField,
            requiresValue: false,
        });
    }
    return registry;
}
