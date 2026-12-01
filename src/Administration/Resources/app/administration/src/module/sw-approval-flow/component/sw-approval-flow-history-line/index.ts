/** @sw-package framework */
import type { PropType } from 'vue';
import type { ApprovalDetail } from '../../approval-flow.types';
import template from './sw-approval-flow-history-line.html.twig';

/** @private */
export type HistoryNode = Pick<ApprovalDetail['executions'][number], 'id' | 'diagramId' | 'nodeId'> & { label: string };

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-history-line',
    template,
    props: {
        actor: { type: String, required: true },
        action: { type: String, required: true },
        node: { type: Object as PropType<HistoryNode>, default: null },
        target: { type: Object as PropType<HistoryNode>, default: null },
    },
    emits: ['locate'],
});
