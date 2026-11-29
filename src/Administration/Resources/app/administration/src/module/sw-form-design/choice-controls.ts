/** @sw-package framework */
import type FormControlRegistry from 'src/app/service/form-control-registry';

/** @private */
export interface ChoiceOption {
    value: string;
    label: string;
}

/** @private */
export function choiceOptions(settings?: Record<string, unknown>, setting = 'options'): ChoiceOption[] {
    return (settings?.[setting] as ChoiceOption[] | undefined) ?? [];
}

/** @private */
export function registerChoiceInputs(controls: FormControlRegistry): void {
    controls.registerInput('singleChoice', (field) => ({
        component: 'mt-select',
        props: { options: choiceOptions(field['x-shopwell-settings']) },
    }));
    controls.registerInput('multiChoice', (field) => ({
        component: 'mt-select',
        props: { options: choiceOptions(field['x-shopwell-settings']), enableMultiSelection: true },
        normalize: (value) => (Array.isArray(value) && value.length === 0 ? undefined : value),
    }));
}
