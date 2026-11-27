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

type DesignNode = ApprovalDesignGraph['nodes'][number];
type Connection = ApprovalDesignGraph['connections'][number];

interface OutputLane {
    port: string;
    paths: Connection[];
    child?: DesignNode;
    width: number;
}

function branchLanes(document: ApprovalDesignGraph, views: Record<string, ApprovalNodeView>) {
    const nodes = new Map(document.nodes.map((node) => [node.id, node]));
    const incoming = new Map<string, number>();
    const outgoing = new Map<string, Connection[]>();
    for (const edge of document.connections) {
        incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
        const exits = outgoing.get(edge.source) ?? [];
        exits.push(edge);
        outgoing.set(edge.source, exits);
    }

    // Measure from the leaves up. A shared destination no longer belongs to an individual branch.
    const lanes = new Map<string, OutputLane[]>();
    const widths = new Map<string, number>();
    const ordered = [...document.nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    for (const node of [...ordered].reverse()) {
        const exits = outgoing.get(node.id) ?? [];
        const order = views[node.id]?.outputOrder;
        if (!order && exits.length > 1) {
            continue;
        }
        const ports = order ?? exits.map((edge) => edge.sourcePort);
        const outputs = ports.map((port) => {
            const paths = exits.filter((edge) => edge.sourcePort === port);
            const target = paths.length === 1 ? nodes.get(paths[0].target) : undefined;
            const child =
                target && widths.has(target.id) && incoming.get(target.id) === 1 && target.position.y > node.position.y
                    ? target
                    : undefined;
            return { port, paths, child, width: child ? (widths.get(child.id) ?? LANE_WIDTH) : LANE_WIDTH };
        });
        lanes.set(node.id, outputs);
        widths.set(
            node.id,
            Math.max(
                LANE_WIDTH,
                outputs.reduce((sum, lane) => sum + lane.width, 0),
            ),
        );
    }
    return { widths, lanes };
}

interface RowEntry {
    node: DesignNode;
    cell: NodeMetadata;
}

function layoutRows(document: ApprovalDesignGraph, cells: Cells) {
    const rows = new Map<number, RowEntry[]>();
    document.nodes.forEach((node, index) => {
        const row = rows.get(node.position.y) ?? [];
        row.push({ node, cell: cells.nodes[index] });
        rows.set(node.position.y, row);
    });
    return [...rows.entries()].sort(([a], [b]) => a - b);
}

/** Project ordered outputs and their owned paths without changing the saved graph. @private */
export function layoutBranchRows(
    cells: Cells,
    document: ApprovalDesignGraph,
    views: Record<string, ApprovalNodeView>,
    traced?: Set<string>,
): void {
    if (document.meta.editingMode !== 'oa' || !Object.values(views).some((view) => view.outputOrder?.length)) {
        return;
    }
    const { widths, lanes } = branchLanes(document, views);
    const edges = new Map(document.connections.map((edge, index) => [edge.id, cells.edges[index]]));
    const centers = new Map<string, number>();

    function renderOutput(node: DesignNode, lane: OutputLane, center: number, y: number): void {
        const { port, child, paths } = lane;
        if (child) {
            centers.set(child.id, center);
        }
        const view = views[node.id];
        const branch = {
            owner: node.id,
            port,
            title: view.outputLabels?.[port] ?? port,
            description: view.outputDescriptions?.[port] ?? '',
        };
        const opacity = traced && !paths.some((edge) => traced.has(edge.id)) ? 0.4 : 1;
        const card = branchCard(branch, center, y, opacity);
        cells.nodes.push(card);
        cells.edges.push(branchStem(card, branch, opacity));
        for (const path of paths) {
            const edge = edges.get(path.id);
            if (edge) {
                edge.source = { cell: String(card.id), anchor: 'bottom' };
                edge.labels = [];
            }
        }
    }

    function centerOf({ node, cell }: RowEntry): number {
        return centers.get(node.id) ?? node.position.x + (cell.width ?? 0) / 2;
    }

    function placeRow(row: RowEntry[], y: number): boolean {
        let rowEnd = -Infinity;
        for (const entry of row.sort((a, b) => centerOf(a) - centerOf(b))) {
            const { node, cell } = entry;
            const center = centerOf(entry);
            const placed = centers.has(node.id);
            cell.y = y;
            if (placed) {
                cell.x = center - (cell.width ?? 0) / 2;
                cell.data = { autoPositioned: true };
            }
            const outputs = lanes.get(node.id) ?? [];
            if (!views[node.id]?.outputOrder?.length) {
                const child = outputs[0]?.child;
                if (placed && child) {
                    centers.set(child.id, center);
                }
                continue;
            }
            const width = widths.get(node.id) ?? LANE_WIDTH;
            let left = Math.max(rowEnd, center - width / 2);
            for (const lane of outputs) {
                renderOutput(node, lane, left + lane.width / 2, cell.y + 116);
                left += lane.width;
            }
            rowEnd = left;
        }
        return rowEnd !== -Infinity;
    }

    let verticalOffset = 0;
    for (const [y, row] of layoutRows(document, cells)) {
        if (placeRow(row, y + verticalOffset)) {
            verticalOffset += ROW_SPACE;
        }
    }
}
