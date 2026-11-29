/** @sw-package framework */
import type { PropType } from 'vue';
import type { FormField } from '../../form-layout';
import { lineItemColumns } from '../../line-items';
import template from './sw-form-design-line-items-preview.html.twig';
import './sw-form-design-line-items-preview.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-line-items-preview',
    template,
    props: {
        field: { type: Object as PropType<FormField>, required: true },
    },
    computed: {
        columns() {
            return lineItemColumns(this.field.settings);
        },
    },
});
