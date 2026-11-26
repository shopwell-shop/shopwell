/** @sw-package framework */
import type { PropType } from 'vue';
import type { ApprovalNodeInsertion } from 'src/module/sw-approval-flow/designer/approval-designer.service';
import { fromMinorUnits, toMinorUnits } from '../../service/payment-transfer.api.service';
import template from './sw-finance-transfer-amount-settings.html.twig';

const MAX_THRESHOLD = 10_000_000_000;

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,

    props: {
        node: { type: Object as PropType<ApprovalNodeInsertion['node']>, required: true },
        readOnly: { type: Boolean, default: false },
    },

    emits: ['update:configuration'],

    data() {
        return { currencyText: '', amountText: '' };
    },

    computed: {
        currency(): string | undefined {
            const code = this.currencyText.trim().toUpperCase();

            return /^[A-Z]{3}$/.test(code) ? code : undefined;
        },
        threshold(): number | undefined {
            if (!this.currency) {
                return undefined;
            }

            const amount = toMinorUnits(this.amountText, this.currency);

            return amount !== null && amount <= MAX_THRESHOLD ? amount : undefined;
        },
    },

    watch: {
        node: {
            immediate: true,
            handler(node: ApprovalNodeInsertion['node']) {
                const { currency, threshold } = node.config;
                if (currency !== this.currency) {
                    this.currencyText = typeof currency === 'string' ? currency : '';
                }
                if (threshold !== this.threshold) {
                    this.amountText = typeof threshold === 'number' ? fromMinorUnits(threshold, this.currency) : '';
                }
            },
        },
    },

    methods: {
        updateCurrency(value: string): void {
            const previous = this.currency;
            this.currencyText = value;
            if (this.currency !== previous) {
                this.amountText = '';
            }
            this.emitConfiguration();
        },

        updateAmount(value: string): void {
            this.amountText = value;
            this.emitConfiguration();
        },

        emitConfiguration(): void {
            this.$emit('update:configuration', {
                ...(this.currency ? { currency: this.currency } : {}),
                ...(this.threshold === undefined ? {} : { threshold: this.threshold }),
            });
        },
    },
});
