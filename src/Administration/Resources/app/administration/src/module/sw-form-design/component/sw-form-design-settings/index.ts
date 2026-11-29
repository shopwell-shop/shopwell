/** @sw-package framework */
import type { PropType } from 'vue';
import type { ChoiceOption } from '../../choice-controls';
import type { FormField } from '../../form-layout';
import template from './sw-form-design-settings.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-settings',
    template,
    props: {
        field: { type: Object as PropType<FormField | null>, default: null },
        sources: { type: Array as PropType<(ChoiceOption & { options: ChoiceOption[] })[]>, default: () => [] },
        referencedAnswers: { type: Array as PropType<string[]>, default: () => [] },
        editable: { type: Boolean, required: true },
        label: { type: String, required: true },
        settingsProps: { type: Object as PropType<Record<string, unknown>>, default: undefined },
        settingsComponent: { type: String, default: null },
    },
    emits: [
        'label',
        'placeholder',
        'required',
        'visibility',
        'update:settings',
    ],
    computed: {
        answerOptions(): ChoiceOption[] {
            return this.sources.find((source) => source.value === this.field?.visibleWhen?.source)?.options ?? [];
        },
    },
    methods: {
        selectSource(key: string | null) {
            const source = this.sources.find(({ value }) => value === key);
            if (key === this.field?.visibleWhen?.source) {
                return;
            }
            this.$emit(
                'visibility',
                source ? { source: source.value, equals: source.options[0]?.value ?? true } : undefined,
            );
        },
    },
});
