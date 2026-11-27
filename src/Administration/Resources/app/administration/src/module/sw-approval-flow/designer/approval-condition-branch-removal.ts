/** @sw-package framework */
import type { CanvasExtensionContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import type ApprovalDesignerService from './approval-designer.service';
import { conditionNode } from './approval-condition-branch';
import type { ConditionBranch } from './approval-condition.extension';

type BranchTarget = { conditionId: string; branchId: string };

/** @private */
export const REMOVE_CONDITION_BRANCH = 'approval:remove-condition-branch';

function conditionWithBranch(graph: ApprovalDesignGraph, target: BranchTarget) {
    const node = conditionNode(graph, target.conditionId);
    const branches = node?.config.branches as ConditionBranch[] | undefined;
    if (target.branchId !== 'fallback' && branches?.some(({ id }) => id === target.branchId)) {
        return node;
    }
}

/** Follow a route until another incoming connection or scope still needs the target. @private */
export function branchRemovalScope(graph: ApprovalDesignGraph, target: BranchTarget, designer: ApprovalDesignerService) {
    const remaining = new Map<string, number>();
    const outgoing = new Map<string, string[]>();
    const pending: string[] = [];
    const retained = new Set<string>();
    const removed = new Set<string>();
    const protectedIds = new Set([target.conditionId]);

    function addReference(source: string, destination: string, selected: boolean): void {
        remaining.set(destination, (remaining.get(destination) ?? 0) + 1);
        if (selected) {
            pending.push(destination);
            return;
        }
        const targets = outgoing.get(source) ?? [];
        targets.push(destination);
        outgoing.set(source, targets);
    }

    for (const edge of graph.connections) {
        addReference(edge.source, edge.target, edge.source === target.conditionId && edge.sourcePort === target.branchId);
    }
    for (const node of graph.nodes) {
        if (node.type === 'core:start' || node.type === 'core:end') {
            protectedIds.add(node.id);
        }
        const scope = designer.getNode(`${node.type}@${node.typeVersion}`)?.branchScope?.(graph, node.id);
        if (scope) {
            addReference(node.id, scope.joinId, false);
        }
    }

    // Consume each lost reference once. An internal join becomes exclusive after its last incoming path is removed.
    for (let index = 0; index < pending.length; index += 1) {
        const id = pending[index];
        const count = (remaining.get(id) ?? 0) - 1;
        remaining.set(id, count);
        if (count > 0 || protectedIds.has(id)) {
            retained.add(id);
            continue;
        }

        retained.delete(id);
        removed.add(id);
        for (const next of outgoing.get(id) ?? []) {
            pending.push(next);
        }
    }

    return { removed, retained };
}

/** @private */
export function registerConditionBranchRemoval(
    { commands, ui }: CanvasExtensionContext<ApprovalDesignGraph>,
    designer: ApprovalDesignerService,
): void {
    ui.registerComponent({
        name: REMOVE_CONDITION_BRANCH,
        position: 'dialog',
        component: 'sw-approval-flow-condition-remove-modal',
    });
    commands.register({
        name: REMOVE_CONDITION_BRANCH,
        canExecute: ({ document }, payload) => !!conditionWithBranch(document, payload as BranchTarget),
        execute(document, payload) {
            const target = payload as BranchTarget;
            const condition = conditionWithBranch(document, target);
            if (!condition) {
                return document;
            }

            const { removed } = branchRemovalScope(document, target, designer);
            const branches = condition.config.branches as ConditionBranch[];
            condition.config.branches = branches.filter(({ id }) => id !== target.branchId);
            condition.ports = condition.ports.filter(({ id }) => id !== target.branchId);
            document.nodes = document.nodes.filter(({ id }) => !removed.has(id));
            document.connections = document.connections.filter(
                (edge) =>
                    !(edge.source === target.conditionId && edge.sourcePort === target.branchId) &&
                    !removed.has(edge.source) &&
                    !removed.has(edge.target),
            );
            document.layout.nodes = document.layout.nodes.filter(({ nodeId }) => !removed.has(nodeId));
            return document;
        },
    });
}
