/** @sw-package framework */
import type { CanvasExtensionContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import { conditionNode } from './approval-condition-branch';
import type { ConditionBranch } from './approval-condition.extension';

/** @private */
export const ORDER_CONDITION_BRANCHES = 'approval:order-condition-branches';

type BranchOrder = { conditionId: string; branchIds: string[] };

/** @private */
export function registerConditionBranchOrder({ commands, ui }: CanvasExtensionContext<ApprovalDesignGraph>): void {
    ui.registerComponent({
        name: ORDER_CONDITION_BRANCHES,
        position: 'dialog',
        component: 'sw-approval-flow-condition-order-modal',
    });
    commands.register({
        name: ORDER_CONDITION_BRANCHES,
        canExecute: ({ document }, payload) => {
            const { conditionId, branchIds } = payload as BranchOrder;
            const branches = conditionNode(document, conditionId)?.config.branches as ConditionBranch[] | undefined;
            if (!branches || branches.length !== branchIds.length) {
                return false;
            }

            const requested = new Set(branchIds);
            return (
                branches.every(({ id }) => requested.has(id)) && branches.some(({ id }, index) => id !== branchIds[index])
            );
        },
        execute(document, payload) {
            const { conditionId, branchIds } = payload as BranchOrder;
            const node = conditionNode(document, conditionId);
            if (node) {
                const branches = node.config.branches as ConditionBranch[];
                const priority = Object.fromEntries(branchIds.map((id, index) => [id, index]));
                branches.sort((left, right) => priority[left.id] - priority[right.id]);
            }
            return document;
        },
    });
}
