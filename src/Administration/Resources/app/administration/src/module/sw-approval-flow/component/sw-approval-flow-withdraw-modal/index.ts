/** @sw-package framework */
import type { PropType } from 'vue';
import type { HttpError } from 'src/core/factory/http-client.types';
import type { ApprovalDetail } from '../../service/approval-flow.api.service';
import template from './sw-approval-flow-withdraw-modal.html.twig';
import './sw-approval-flow-withdraw-modal.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-withdraw-modal',
    template,
    inject: ['approvalFlowApiService'],
    emits: ['close', 'refresh'],
    props: {
        action: { type: Object as PropType<NonNullable<ApprovalDetail['withdrawalAction']>>, required: true },
    },
    data() {
        return {
            reason: '',
            isSubmitting: false,
            failure: null as 'unavailable' | 'retry' | null,
        };
    },
    computed: {
        canSubmit(): boolean {
            return !!this.reason.trim() && this.reason.trim().length <= 255 && !this.isSubmitting;
        },
    },
    methods: {
        async submit(): Promise<void> {
            if (!this.canSubmit) {
                return;
            }
            this.isSubmitting = true;
            try {
                await this.approvalFlowApiService.withdraw(this.action.path, this.reason.trim());
                this.$emit('refresh');
            } catch (error) {
                const status = (error as HttpError).response?.status;
                this.failure = status && status >= 400 && status < 500 && status !== 429 ? 'unavailable' : 'retry';
            } finally {
                this.isSubmitting = false;
            }
        },
    },
});
