/** @sw-package framework */
import type { PropType } from 'vue';
import type { ApprovalBusinessDescriptor } from '../../approval-flow-design.types';
import type { ApprovalDesignNode } from '../../designer/approval-editor-session';
import { copyRecipientIds } from '../../designer/approval-copy.extension';
import template from './sw-approval-flow-copy-settings.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inheritAttrs: false,
    props: {
        node: { type: Object as PropType<ApprovalDesignNode>, required: true },
        businessType: { type: String, default: undefined },
        formSchemaRef: { type: String, default: undefined },
        businessTypes: { type: Array as PropType<ApprovalBusinessDescriptor[]>, required: true },
        readOnly: { type: Boolean, default: false },
    },
    emits: ['update:configuration'],
    computed: {
        recipientIds(): string[] {
            return copyRecipientIds(this.node);
        },
    },
});
