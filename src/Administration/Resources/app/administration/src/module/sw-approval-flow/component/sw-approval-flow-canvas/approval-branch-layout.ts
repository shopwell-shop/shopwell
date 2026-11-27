/** @sw-package framework */
import type { NodeMetadata, EdgeMetadata } from '@antv/x6';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import type { ApprovalDesignGraph } from '../../service/approval-flow-design.api.service';

/** @private */
export const APPROVAL_BRANCH_ROUTER = 'approval-flow-vertical-branch';

const BRANCH_WIDTH = 204;
const BRANCH_HEIGHT = 52;
const ROW_SPACE = 100;
const LANE_WIDTH = 352;

type Cells = { nodes: NodeMetadata[]; edges: EdgeMetadata[] };

interface Branch {
    owner: string;
    port: string;
    title: string;
    description: string;
}

function branchCard(branch: Branch, center: number, y: number, opacity: number): NodeMetadata {
    const { owner, port, title, description } = branch;
    return {
        id: 'branch:' + JSON.stringify([owner, port]),
        shape: 'rect',
        x: center - BRANCH_WIDTH / 2,
        y,
        width: BRANCH_WIDTH,
        height: BRANCH_HEIGHT,
        data: { output: port, owner, autoPositioned: true },
        markup: [
            { tagName: 'rect', selector: 'body' },
            { tagName: 'text', selector: 'label' },
            { tagName: 'text', selector: 'description' },
        ],
        attrs: {
            body: {
                refWidth: '100%',
                refHeight: '100%',
                rx: 8,
                ry: 8,
                fill: 'var(--color-background-primary-default)',
                stroke: 'var(--color-border-primary-default)',
                strokeWidth: 1,
                cursor: 'pointer',
                tabindex: 0,
                role: 'button',
                'aria-label': [title, description].filter(Boolean).join(' · '),
                'data-approval-output': port,
                'data-approval-owner': owner,
            },
            label: {
                refX: 12,
                refY: description ? 16 : 26,
                textAnchor: 'start',
                textVerticalAnchor: 'middle',
                textWrap: { text: title, width: BRANCH_WIDTH - 26, height: 19, ellipsis: true },
                fontSize: 13,
                fontWeight: 600,
                fill: 'var(--color-text-primary-default)',
                pointerEvents: 'none',
            },
            description: {
                refX: 12,
                refY: 35,
                textAnchor: 'start',
                textVerticalAnchor: 'middle',
                textWrap: { text: description, width: BRANCH_WIDTH - 26, height: 17, ellipsis: true },
                fontSize: 12,
                fill: 'var(--color-text-secondary-default)',
                pointerEvents: 'none',
            },
            root: { title: [title, description].filter(Boolean).join('\n'), opacity },
        },
    };
}

function branchStem(card: NodeMetadata, { owner, port }: Branch, opacity: number): EdgeMetadata {
    return {
        id: 'stem:' + card.id,
        source: { cell: 'node:' + owner, port },
        target: { cell: String(card.id), anchor: 'top' },
        router: APPROVAL_BRANCH_ROUTER,
        connector: { name: 'rounded', args: { radius: 8 } },
        data: { owner, output: port },
        attrs: { root: { opacity }, line: { targetMarker: null, stroke: 'var(--sw-approval-flow-edge)', strokeWidth: 1 } },
    };
}

function orderedOutputRows(document: ApprovalDesignGraph, views: Record<string, ApprovalNodeView>) {
    const rows = new Map<number, typeof document.nodes>();
    for (const node of document.nodes) {
        if (views[node.id]?.outputOrder?.length) {
            const row = rows.get(node.position.y) ?? [];
            row.push(node);
            rows.set(node.position.y, row);
        }
    }
    return rows;
}

/** Add a visual row for ordered outputs. Branch cards and their stems never enter the saved graph. @private */
export function layoutBranchRows(
    cells: Cells,
    document: ApprovalDesignGraph,
    views: Record<string, ApprovalNodeView>,
    traced?: Set<string>,
): Cells {
    if (document.meta.editingMode !== 'oa') {
        return cells;
    }
    const rows = orderedOutputRows(document, views);
    if (!rows.size) {
        return cells;
    }
    const levels = [...rows.keys()].sort((a, b) => a - b);
    const projected = new Map(document.nodes.map((node, index) => [node.id, cells.nodes[index]]));
    const edges = new Map(document.connections.map((edge, index) => [edge.id, cells.edges[index]]));
    document.nodes.forEach((node, index) => {
        cells.nodes[index].y = node.position.y + levels.filter((height) => height < node.position.y).length * ROW_SPACE;
    });
    for (const row of rows.values()) {
        let nextCenter = -Infinity;
        for (const node of row.sort((a, b) => a.position.x - b.position.x)) {
            const source = projected.get(node.id);
            const order = views[node.id].outputOrder;
            if (!source || !order) {
                continue;
            }
            const left = Math.max(
                nextCenter,
                (source.x ?? 0) + (source.width ?? 0) / 2 - ((order.length - 1) * LANE_WIDTH) / 2,
            );
            nextCenter = left + order.length * LANE_WIDTH;
            const outgoing = document.connections.filter((edge) => edge.source === node.id);
            alignSiblingReviews(document, projected, outgoing, order);
            order.forEach((port, index) => {
                const paths = outgoing.filter((connection) => connection.sourcePort === port);
                const center = left + index * LANE_WIDTH;
                const branch = {
                    owner: node.id,
                    port,
                    title: views[node.id].outputLabels?.[port] ?? port,
                    description: views[node.id].outputDescriptions?.[port] ?? '',
                };
                const opacity = traced && !paths.some((edge) => traced.has(edge.id)) ? 0.4 : 1;
                const card = branchCard(branch, center, (source.y ?? 0) + 116, opacity);
                cells.nodes.push(card);
                cells.edges.push(branchStem(card, branch, opacity));
                for (const path of paths) {
                    const connection = edges.get(path.id);
                    if (connection) {
                        connection.source = { cell: String(card.id), anchor: 'bottom' };
                        connection.labels = [];
                    }
                }
            });
        }
    }
    return cells;
}

function alignSiblingReviews(
    document: ApprovalDesignGraph,
    projected: Map<string, NodeMetadata>,
    outgoing: ApprovalDesignGraph['connections'],
    order: string[],
) {
    const targets = order.map((port) => outgoing.find((edge) => edge.sourcePort === port)?.target);
    const nodes = targets.map((target) => document.nodes.find((node) => node.id === target));
    const exits = targets.map((target) => document.connections.filter((edge) => edge.source === target));
    if (
        !nodes.every(
            (node) =>
                node?.type === 'core:approval' &&
                node.position.y === nodes[0]?.position.y &&
                document.connections.filter((edge) => edge.target === node.id).length === 1,
        ) ||
        !exits.every((exit) => exit.length === 1 && exit[0].target === exits[0][0]?.target)
    ) {
        return;
    }
    const columns = nodes.flatMap((node) => (node ? [node.position.x] : [])).sort((a, b) => a - b);
    nodes.forEach((node, index) => {
        const cell = node && projected.get(node.id);
        if (cell) {
            cell.x = columns[index];
            cell.data = { autoPositioned: true };
        }
    });
}
