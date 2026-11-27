/** @sw-package framework */
import type { CanvasExtensionContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph, ApprovalNodeDescriptor } from '../service/approval-flow-design.api.service';
import type { ApprovalDesignNode } from './approval-editor-session';
import { canConnect } from './approval-editor-session';
import { APPROVAL_NODE_STEP } from './approval-editing.extension';
import type ApprovalDesignerService from './approval-designer.service';
import { commonBranchContinuation } from './approval-branch-continuation';
import type { ConditionBranch } from './approval-condition.extension';

/** @private */
export const ADD_CONDITION_BRANCH = 'approval:add-condition-branch';
/** @private */
export const APPLY_CONDITION_BRANCH = 'approval:apply-condition-branch';

type Destination = { target: string; targetPort: string };
type BranchEdit = {
    conditionId: string;
    branchId: string;
    label: string;
    beforeBranchId?: string;
    destination?: Destination;
    review?: ApprovalDesignNode;
};

const COLUMN_STEP = 352;

/** @private */
export function conditionNode(graph: ApprovalDesignGraph, id: string) {
    return graph.nodes.find((node) => node.id === id && node.type === 'core:condition' && node.typeVersion === '1.0.0');
}

function branchOutput(id: string): ApprovalDesignNode['ports'][number] {
    return { id, direction: 'output', channel: 'control', cardinality: 'one' };
}

/** @private */
export function conditionBranchRoutes(
    graph: ApprovalDesignGraph,
    edit: { conditionId: string; branchId: string },
    nodeTypes: readonly ApprovalNodeDescriptor[],
    designer: ApprovalDesignerService,
): { targets: Destination[]; continuation?: Destination } {
    const { conditionId, branchId } = edit;
    const condition = conditionNode(graph, conditionId);
    if (!condition || condition.ports.some(({ id }) => id === branchId)) {
        return { targets: [] };
    }

    const continuation = commonBranchContinuation(graph, conditionId, nodeTypes);
    const siblings = graph.connections.filter((edge) => edge.source === conditionId);
    const shareable = continuation ? [...siblings, continuation] : siblings;
    const nodes = graph.nodes.map((node) => {
        if (node === condition) {
            return { ...node, ports: [...node.ports, branchOutput(branchId)] };
        }
        return {
            ...node,
            ports: node.ports.map((port) =>
                designer.canShareBranchInput(node, port.id) &&
                shareable.some(({ target, targetPort }) => target === node.id && targetPort === port.id)
                    ? { ...port, cardinality: 'many' as const }
                    : port,
            ),
        };
    });
    const prospective = { ...graph, nodes };
    const scopes = graph.nodes.flatMap((node) => {
        const scope = designer.getNode(`${node.type}@${node.typeVersion}`)?.branchScope?.(graph, node.id);
        return scope ? [scope] : [];
    });
    const targets: Destination[] = [];
    for (const node of nodes) {
        const inSameLane = scopes.every(({ joinId, lanes }) => {
            const lane = lanes.find((members) => members.has(conditionId));
            return node.id === joinId ? !!lane : lanes.find((members) => members.has(node.id)) === lane;
        });
        if (!inSameLane) {
            continue;
        }
        for (const port of node.ports) {
            const destination = { target: node.id, targetPort: port.id };
            if (
                port.direction === 'input' &&
                canConnect(prospective, { ...destination, source: conditionId, sourcePort: branchId })
            ) {
                targets.push(destination);
            }
        }
    }
    return {
        targets,
        continuation: targets.find(
            (target) => target.target === continuation?.target && target.targetPort === continuation.targetPort,
        ),
    };
}

function positionReview(graph: ApprovalDesignGraph, source: ApprovalDesignNode, target?: ApprovalDesignNode) {
    const vertical = graph.meta.editingMode === 'oa';
    const { x, y } = source.position;
    const row = y + APPROVAL_NODE_STEP;
    if (vertical && target && target.position.y > y && target.position.y < row + APPROVAL_NODE_STEP) {
        const targetY = target.position.y;
        const shift = row + APPROVAL_NODE_STEP - targetY;
        for (const node of graph.nodes) {
            if (node.position.y >= targetY) {
                node.position.y += shift;
            }
        }
    }
    if (vertical) {
        const neighbors = graph.nodes.filter((node) => Math.abs(node.position.y - row) < APPROVAL_NODE_STEP);
        const siblings = graph.connections.filter((edge) => edge.source === source.id);
        const aligned =
            neighbors.length > 0 &&
            neighbors.every(
                (node) =>
                    node.position.y === row &&
                    node.ports.filter((port) => port.direction === 'output').length === 1 &&
                    siblings.some((edge) => edge.target === node.id),
            );
        if (aligned) {
            const left = x - (neighbors.length * COLUMN_STEP) / 2;
            neighbors
                .sort((a, b) => a.position.x - b.position.x)
                .forEach((node, index) => {
                    node.position.x = left + index * COLUMN_STEP;
                });
            return { x: left + neighbors.length * COLUMN_STEP, y: row };
        }
        return { x: neighbors.reduce((right, node) => Math.max(right, node.position.x + COLUMN_STEP), x), y: row };
    }
    const column = x + COLUMN_STEP;
    const neighbors = graph.nodes.filter((node) => Math.abs(node.position.x - column) < COLUMN_STEP);
    return { x: column, y: neighbors.reduce((bottom, node) => Math.max(bottom, node.position.y + APPROVAL_NODE_STEP), y) };
}

function applyBranch(graph: ApprovalDesignGraph, edit: BranchEdit): ApprovalDesignGraph {
    const condition = conditionNode(graph, edit.conditionId);
    if (!condition) {
        return graph;
    }
    const branches = condition.config.branches as ConditionBranch[];
    const index = edit.beforeBranchId ? branches.findIndex((branch) => branch.id === edit.beforeBranchId) : branches.length;
    branches.splice(index, 0, { id: edit.branchId, label: edit.label, groups: [[{}]] });
    condition.ports.push(branchOutput(edit.branchId));

    let source = condition.id;
    let sourcePort = edit.branchId;
    const target = graph.nodes.find(({ id }) => id === edit.destination?.target);
    function connect(targetId: string, targetPort: string): void {
        graph.connections.push({
            id: Shopwell.Utils.createId(),
            source,
            sourcePort,
            target: targetId,
            targetPort,
            condition: { kind: 'always' },
            extensions: {},
        });
    }
    if (edit.review) {
        edit.review.position = positionReview(graph, condition, target);
        graph.nodes.push(edit.review);
        connect(edit.review.id, 'in');
        source = edit.review.id;
        sourcePort = 'out';
    }
    if (edit.destination && target) {
        const input = target.ports.find(({ id }) => id === edit.destination?.targetPort);
        if (input && graph.connections.some((edge) => edge.target === target.id && edge.targetPort === input.id)) {
            input.cardinality = 'many';
        }
        connect(target.id, edit.destination.targetPort);
    }
    return graph;
}

/** @private */
export function registerConditionBranchActions(
    { commands, ui }: CanvasExtensionContext<ApprovalDesignGraph>,
    nodeTypes: readonly ApprovalNodeDescriptor[],
    designer: ApprovalDesignerService,
): void {
    ui.registerComponent({
        name: ADD_CONDITION_BRANCH,
        position: 'dialog',
        component: 'sw-approval-flow-condition-branch-modal',
    });
    ui.registerAction({
        name: ADD_CONDITION_BRANCH,
        command: ADD_CONDITION_BRANCH,
        position: 'node-menu',
        labelKey: 'sw-approval-flow.condition.addBranch',
        icon: 'regular-plus',
        order: 10,
        when: ({ canEdit, document }, { nodeId }) => canEdit && !!nodeId && !!conditionNode(document, nodeId),
        payload: (_state, { nodeId }) => nodeId,
    });
    commands.register({
        name: ADD_CONDITION_BRANCH,
        mutatesDocument: false,
        canExecute: ({ canEdit, document }, payload) => canEdit && !!conditionNode(document, payload as string),
        execute(document, payload, context) {
            context.selection.selectNode(payload as string);
            context.ui.openDialog(ADD_CONDITION_BRANCH, { conditionId: payload, branchId: Shopwell.Utils.createId() });
            return document;
        },
    });
    commands.register({
        name: APPLY_CONDITION_BRANCH,
        canExecute: ({ document }, payload) => {
            const edit = payload as BranchEdit;
            const condition = conditionNode(document, edit.conditionId);
            if (
                !condition ||
                !edit.label.trim() ||
                (edit.beforeBranchId !== undefined &&
                    !(condition.config.branches as ConditionBranch[]).some(({ id }) => id === edit.beforeBranchId)) ||
                condition.ports.some(({ id }) => id === edit.branchId) ||
                (edit.review && document.nodes.some(({ id }) => id === edit.review?.id))
            ) {
                return false;
            }
            const { targets } = conditionBranchRoutes(document, edit, nodeTypes, designer);
            return edit.destination
                ? targets.some(
                      ({ target, targetPort }) =>
                          edit.destination?.target === target && edit.destination.targetPort === targetPort,
                  )
                : !!edit.review && targets.length === 0;
        },
        execute: (document, payload) => applyBranch(document, payload as BranchEdit),
    });
}
