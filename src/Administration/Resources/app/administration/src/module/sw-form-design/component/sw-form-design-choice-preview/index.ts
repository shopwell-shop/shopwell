/** @sw-package framework */
import type { PropType } from 'vue';
import { choiceOptions } from '../../choice-controls';
import type { FormField } from '../../form-layout';
import template from './sw-form-design-choice-preview.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-choice-preview',
    template,
    props: {
        field: { type: Object as PropType<FormField>, required: true },
    },
    computed: {
        options() {
            return choiceOptions(this.field.settings);
        },
    },
});
