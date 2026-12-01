/** @sw-package framework */
import template from './sw-approval-flow-task-menu.html.twig';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-task-menu',
    template,
    props: {
        additionalReview: { type: Boolean, required: true },
    },
    emits: ['select'],
});
