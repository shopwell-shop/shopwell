/** @sw-package framework */
import type { ApprovalBusinessDescriptor } from '../service/approval-flow-design.api.service';
import type ApprovalConditionRegistry from './approval-condition-registry';
import type { ConditionField } from './approval-condition.extension';

type ChoiceSchema = { type?: string; oneOf?: { const?: unknown; title?: unknown }[] };
type ConditionProperty = Omit<ConditionField, 'options'> & ChoiceSchema & { items?: ChoiceSchema };

function choiceOptions(property: ConditionProperty): ConditionField['options'] {
    const choices = property.type === 'array' ? property.items : property;
    if (choices?.type !== 'string' || !Array.isArray(choices.oneOf) || !choices.oneOf.length) {
        return undefined;
    }
    const options = [];
    for (const choice of choices.oneOf) {
        if (typeof choice?.const !== 'string' || typeof choice.title !== 'string') {
            return undefined;
        }
        options.push({ value: choice.const, label: choice.title });
    }
    return options;
}

/** @private */
export function conditionFields(
    registry: ApprovalConditionRegistry,
    business?: ApprovalBusinessDescriptor,
): Record<string, ConditionField> {
    if (!business) {
        return {};
    }
    const schema = JSON.parse(business.formSchema) as { properties?: Record<string, ConditionProperty> };
    return Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([key, property]) => {
            const field = { ...property, options: choiceOptions(property) };
            return [
                key,
                {
                    ...field,
                    'x-shopwell-condition': { ...field['x-shopwell-condition'], operators: registry.available(field) },
                },
            ];
        }),
    );
}

/** @private */
export function conditionFieldLabel(
    name: string,
    field: ConditionField | undefined,
    translate: (key: string) => string,
): string {
    const snippet = field?.['x-shopwell-condition']?.labelSnippet ?? field?.['x-shopwell-label-snippet'];
    return snippet ? translate(snippet) : (field?.title ?? name);
}
