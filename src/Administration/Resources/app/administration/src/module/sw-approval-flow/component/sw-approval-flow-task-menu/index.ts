/** @sw-package framework */
import type { PropType } from 'vue';
import type { ApprovalTaskActionContext } from '../../approval-task-actions';
import template from './sw-approval-flow-task-menu.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-task-menu',
    template,
    inject: ['approvalTaskActions'],
    props: {
        context: { type: Object as PropType<ApprovalTaskActionContext>, required: true },
    },
    emits: ['select'],
    computed: {
        actions() {
            return this.approvalTaskActions.available(this.context);
        },
    },
});
