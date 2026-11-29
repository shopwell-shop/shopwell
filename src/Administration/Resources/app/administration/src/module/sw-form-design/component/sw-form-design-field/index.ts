/** @sw-package framework */
import type { PropType } from 'vue';
import type { FormField, LayoutAction } from '../../form-layout';
import template from './sw-form-design-field.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-field',
    template,
    props: {
        field: { type: Object as PropType<FormField>, required: true },
        type: { type: String, required: true },
        previewComponent: { type: String, default: null },
        desktop: { type: Boolean, default: false },
        movable: { type: Boolean, default: false },
        selected: { type: Boolean, required: true },
        actions: { type: Array as PropType<LayoutAction[]>, required: true },
    },
    emits: ['select', 'arrange', 'move'],
    data() {
        return {
            actionIcons: {
                earlier: 'regular-chevron-up-s',
                later: 'regular-chevron-down-s',
                remove: 'regular-trash',
            },
        };
    },
});
