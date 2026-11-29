/** @sw-package framework */
import type { PropType } from 'vue';
import template from './sw-form-design-line-items-totals.html.twig';
import './sw-form-design-line-items-totals.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-line-items-totals',
    template,
    props: {
        totals: { type: Array as PropType<{ key: string; label: string; total: string | null }[]>, required: true },
    },
});
