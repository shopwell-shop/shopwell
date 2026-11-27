/** @sw-package framework */
import type { CanvasExtensionContext } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import type { ApprovalDesignNode } from './approval-editor-session';
import { canConnect } from './approval-editor-session';
import { findParallelRegion, PARALLEL_JOIN, PARALLEL_SPLIT } from './approval-parallel-region';
import type ApprovalDesignerService from './approval-designer.service';
import type { ApprovalNodeInsertion } from './approval-designer.service';
import { APPROVAL_NODE_STEP } from './approval-editing.extension';

const VERSION = '1.0.0';
const SPLIT_KEY = `${PARALLEL_SPLIT}@${VERSION}`;
const REMOVE_COMMAND = 'approval:remove-parallel';
const INSERT_COMMAND = 'approval:insert-parallel';
const BRANCH_OFFSET = 176;

/** @private */
export const COLLAPSE_PARALLEL_COMMAND = 'approval:collapse-parallel';

function findPlacement(document: ApprovalDesignGraph, connectionId: string) {
    const incoming = document.connections.find((edge) => edge.id === connectionId);
    const source = document.nodes.find((node) => node.id === incoming?.source);
    const review = document.nodes.find((node) => node.id === incoming?.target);

    if (!incoming || !source || review?.type !== 'core:approval') {
        return;
    }

    const entries = document.connections.filter((edge) => edge.target === review.id);
    const exits = document.connections.filter((edge) => edge.source === review.id);
    if (entries.length !== 1 || exits.length !== 1) {
        return;
    }

    return { source, review, incoming, outgoing: exits[0] };
}

function insertParallelApproval(
    document: ApprovalDesignGraph,
    { connectionId, node: split, nextConnectionId }: ApprovalNodeInsertion,
    designer: ApprovalDesignerService,
): ApprovalDesignGraph {
    const placement = findPlacement(document, connectionId);
    if (!placement) {
        return document;
    }

    const { source, review, incoming, outgoing } = placement;
    const { x, y } = review.position;
    const reviewRow = Math.max(y, source.position.y + 2 * APPROVAL_NODE_STEP);
    const shift = reviewRow - y;
    for (const node of document.nodes) {
        if (node.id === source.id) {
            continue;
        }
        if (node.position.y === y && node.id !== review.id) {
            node.position.x += node.position.x < x ? -BRANCH_OFFSET : BRANCH_OFFSET;
        }
        if (node.position.y > y) {
            node.position.y += shift + APPROVAL_NODE_STEP;
        } else if (node.position.y === y) {
            node.position.y += shift;
        }
    }

    const approval = designer.getNode(`${review.type}@${review.typeVersion}`);
    const secondReview = {
        ...review,
        id: Shopwell.Utils.createId(),
        config: approval?.initialConfiguration() ?? {},
        position: { x: x + BRANCH_OFFSET, y: reviewRow },
        extensions: {},
    };
    const join: ApprovalDesignNode = {
        id: Shopwell.Utils.createId(),
        type: PARALLEL_JOIN,
        typeVersion: VERSION,
        config: {},
        ports: [
            { id: 'in', direction: 'input', channel: 'control', cardinality: 'many' },
            { id: 'out', direction: 'output', channel: 'control', cardinality: 'one' },
        ],
        position: { x, y: reviewRow + APPROVAL_NODE_STEP },
        extensions: {},
    };
    split.config = { joinNodeId: join.id };
    split.position = { x, y: reviewRow - APPROVAL_NODE_STEP };
    review.position = { x: x - BRANCH_OFFSET, y: reviewRow };
    document.nodes.push(split, secondReview, join);

    const left = {
        id: nextConnectionId,
        source: split.id,
        sourcePort: 'left',
        target: review.id,
        targetPort: incoming.targetPort,
        condition: { kind: 'always' },
        extensions: {},
    };
    const arrival = {
        id: Shopwell.Utils.createId(),
        source: review.id,
        sourcePort: outgoing.sourcePort,
        target: join.id,
        targetPort: 'in',
        condition: { kind: 'always' },
        extensions: {},
    };
    document.connections.push(
        left,
        { ...left, id: Shopwell.Utils.createId(), sourcePort: 'right', target: secondReview.id },
        arrival,
        { ...arrival, id: Shopwell.Utils.createId(), source: secondReview.id },
    );
    incoming.target = split.id;
    incoming.targetPort = 'in';
    outgoing.source = join.id;
    outgoing.sourcePort = 'out';

    return document;
}

type ParallelRegion = NonNullable<ReturnType<typeof findParallelRegion>>;
type ParallelBranch = ParallelRegion['branches'][number];
type ParallelRemoval = { splitId: string; port: string };

function collapseParallelRegion(document: ApprovalDesignGraph, region: ParallelRegion, branch: ParallelBranch) {
    if (!branch.nodes.size) {
        return;
    }

    const removed = new Set([...region.members].filter((id) => !branch.nodes.has(id)));
    const nodes = document.nodes.filter(({ id }) => !removed.has(id));
    if (branch.exits.length > 1) {
        const index = nodes.findIndex(({ id }) => id === region.outgoing.target);
        if (index === -1) {
            return;
        }

        const continuation = nodes[index];
        nodes[index] = {
            ...continuation,
            ports: continuation.ports.map((port) =>
                port.id === region.outgoing.targetPort ? { ...port, cardinality: 'many' } : port,
            ),
        };
    }

    const collapsed = {
        ...document,
        nodes,
        connections: document.connections.filter(({ source, target }) => !removed.has(source) && !removed.has(target)),
        layout: { ...document.layout, nodes: document.layout.nodes.filter(({ nodeId }) => !removed.has(nodeId)) },
    };
    const incoming = { ...region.incoming, target: branch.entry.target, targetPort: branch.entry.targetPort };
    if (!canConnect(collapsed, incoming)) {
        return;
    }
    collapsed.connections.push(incoming);

    for (const [index, exit] of branch.exits.entries()) {
        const outgoing = {
            ...region.outgoing,
            id: index === 0 ? region.outgoing.id : exit.id,
            source: exit.source,
            sourcePort: exit.sourcePort,
        };
        if (!canConnect(collapsed, outgoing)) {
            return;
        }

        collapsed.connections.push(outgoing);
    }

    return collapsed;
}

function removableBranches(document: ApprovalDesignGraph, splitId: string) {
    const region = findParallelRegion(document, splitId);
    if (!region) {
        return [];
    }

    return region.branches.filter((branch) => collapseParallelRegion(document, region, branch));
}

function prepareParallelRemoval(document: ApprovalDesignGraph, { splitId, port }: ParallelRemoval) {
    const region = findParallelRegion(document, splitId);
    const branch = region?.branches.find((lane) => lane.port === port);

    return region && branch ? collapseParallelRegion(document, region, branch) : undefined;
}

function registerParallelRemoval({ commands, ui }: CanvasExtensionContext<ApprovalDesignGraph>): void {
    ui.registerComponent({
        name: REMOVE_COMMAND,
        position: 'dialog',
        component: 'sw-approval-flow-parallel-remove-modal',
    });
    ui.registerAction({
        name: REMOVE_COMMAND,
        position: 'node-menu',
        labelKey: 'sw-approval-flow.designer.removeParallel',
        icon: 'regular-trash',
        order: 100,
        command: REMOVE_COMMAND,
        payload: (_state, { nodeId }) => nodeId,
        when: ({ document, canEdit }, { nodeId }) =>
            canEdit && document.nodes.some(({ id, type }) => id === nodeId && type === PARALLEL_SPLIT),
    });
    commands.register({
        name: REMOVE_COMMAND,
        mutatesDocument: false,
        canExecute: ({ document, canEdit }, splitId) => canEdit && removableBranches(document, splitId as string).length > 0,
        execute(document, payload, context) {
            const splitId = payload as string;
            const branches = removableBranches(document, splitId).map(({ port, nodes }) => ({
                port,
                nodeCount: nodes.size,
            }));

            context.ui.openDialog(REMOVE_COMMAND, { splitId, branches });

            return document;
        },
    });
    commands.register({
        name: COLLAPSE_PARALLEL_COMMAND,
        canExecute: ({ document }, payload) => Boolean(prepareParallelRemoval(document, payload as ParallelRemoval)),
        execute: (document, payload) => prepareParallelRemoval(document, payload as ParallelRemoval) ?? document,
    });
}

/** @private */
export function registerApprovalParallelNodes(designer: ApprovalDesignerService): void {
    const settingsComponent = 'sw-approval-flow-node-settings';

    designer.registerNode(SPLIT_KEY, {
        branchScope(graph, nodeId) {
            const region = findParallelRegion(graph, nodeId);
            return region && { joinId: region.outgoing.source, lanes: region.branches.map((branch) => branch.nodes) };
        },
        icon: 'regular-sitemap',
        settingsComponent,
        initialConfiguration: () => ({}),
        removable: false,
        picker: {
            when: (document, connectionId) => connectionId !== undefined && Boolean(findPlacement(document, connectionId)),
        },
        insertCommand: INSERT_COMMAND,
        view: () => ({ tone: 'brand' }),
    });
    designer.registerNode(`${PARALLEL_JOIN}@${VERSION}`, {
        icon: 'regular-compress-arrows',
        settingsComponent,
        initialConfiguration: () => ({}),
        removable: false,
        picker: { when: () => false },
        view: (_node, translate) => ({
            summary: translate('sw-approval-flow.designer.waitForAllBranches'),
            tone: 'neutral',
        }),
    });

    designer.registerExtension({
        name: 'approval:parallel',
        setup(context) {
            registerParallelRemoval(context);
            const { commands } = context;

            commands.register({
                name: INSERT_COMMAND,
                canExecute: ({ document }, payload) => {
                    const insertion = payload as ApprovalNodeInsertion;

                    return Boolean(findPlacement(document, insertion.connectionId));
                },
                execute: (document, payload) => insertParallelApproval(document, payload as ApprovalNodeInsertion, designer),
            });
        },
    });
}
