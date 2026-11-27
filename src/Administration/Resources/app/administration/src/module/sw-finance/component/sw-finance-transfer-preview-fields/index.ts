/** @sw-package framework */
import { toMinorUnits } from '../../service/payment-transfer.api.service';
import template from './sw-finance-transfer-preview-fields.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    emits: ['update:form'],
    data() {
        return { currency: 'CNY', amount: '' };
    },
    computed: {
        sample() {
            const currency = this.currency.trim().toUpperCase();
            const amount = /^[A-Z]{3}$/.test(currency) ? toMinorUnits(this.amount, currency) : null;

            return amount === null || amount > 10_000_000_000 ? null : { currency, amount };
        },
    },
    watch: {
        sample(value) {
            this.$emit('update:form', value);
        },
    },
});
