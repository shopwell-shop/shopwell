/** @sw-package framework */
import type { PropType } from 'vue';
import { choiceOptions, type ChoiceOption } from '../../choice-controls';
import template from './sw-form-design-choice-settings.html.twig';
import './sw-form-design-choice-settings.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-choice-settings',
    template,
    inheritAttrs: false,
    props: {
        modelValue: { type: Object as PropType<Record<string, unknown>>, required: true },
        referencedAnswers: { type: Array as PropType<string[]>, default: () => [] },
        disabled: { type: Boolean, default: false },
    },
    emits: ['update:modelValue'],
    computed: {
        options(): ChoiceOption[] {
            return choiceOptions(this.modelValue);
        },
    },
    methods: {
        addOption() {
            const option = {
                value: Shopwell.Utils.createId(),
                label: this.$t('sw-form-design.choice.option', { number: this.options.length + 1 }),
            };
            this.updateOptions([...this.options, option]);
        },
        renameOption(value: string, label: string) {
            this.updateOptions(this.options.map((option) => (option.value === value ? { ...option, label } : option)));
        },
        removeOption(value: string) {
            this.updateOptions(this.options.filter((option) => option.value !== value));
        },
        updateOptions(options: ChoiceOption[]) {
            this.$emit('update:modelValue', { ...this.modelValue, options });
        },
    },
});
