/** @sw-package framework */
import template from './sw-boolean-select.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    computed: {
        options() {
            return [
                { label: this.$t('global.default.yes'), value: true },
                { label: this.$t('global.default.no'), value: false },
            ];
        },
    },
});
