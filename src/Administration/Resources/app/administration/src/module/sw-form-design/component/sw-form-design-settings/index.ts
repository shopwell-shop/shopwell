/** @sw-package framework */
import type { PropType } from 'vue';
import type { FormField, LayoutAction } from '../../form-layout';
import template from './sw-form-design-settings.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-settings',
    template,
    props: {
        field: { type: Object as PropType<FormField | null>, default: null },
        sources: { type: Array as PropType<{ value: string; label: string }[]>, default: () => [] },
        editable: { type: Boolean, required: true },
        label: { type: String, required: true },
        settingsComponent: { type: String, default: null },
        rowAction: { type: String as PropType<LayoutAction>, default: undefined },
        shared: { type: Boolean, required: true },
    },
    emits: [
        'label',
        'placeholder',
        'required',
        'visibility',
        'arrange',
        'update:settings',
    ],
});
