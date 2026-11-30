/** @sw-package framework */
import type { NodeMetadata, EdgeMetadata } from '@antv/x6';
import { canvasIconMarkup } from './approval-flow-canvas-icons';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import type { ApprovalCanvasGraph } from '../../approval-flow-design.types';

/** @private */
export const APPROVAL_BRANCH_ROUTER = 'approval-flow-vertical-branch';

const BRANCH_WIDTH = 204;
const BRANCH_HEIGHT = 52;
const BRANCH_ICON = {
    x: 12,
    y: (BRANCH_HEIGHT - 16) / 2,
    width: 16,
    height: 16,
    class: 'sw-approval-flow-designer__branch-icon',
    pointerEvents: 'none',
};
const ROW_SPACE = 100;
const LANE_WIDTH = 352;
const NODE_GAP = 32;

type Cells = { nodes: NodeMetadata[]; edges: EdgeMetadata[] };

interface Branch {
    owner: string;
    port: string;
    title: string;
    description: string;
}

function branchCard(branch: Branch, center: number, y: number): NodeMetadata {
    const { owner, port, title, description } = branch;
    return {
        id: 'branch:' + JSON.stringify([owner, port]),
        shape: 'rect',
        x: center - BRANCH_WIDTH / 2,
        y,
        width: BRANCH_WIDTH,
        height: BRANCH_HEIGHT,
        data: { output: port, owner, autoPositioned: true },
        ports: {
            groups: {
                output: {
                    position: 'bottom',
                    attrs: {
                        circle: {
                            r: 3.5,
                            magnet: true,
                            fill: 'var(--color-background-primary-default)',
                            stroke: 'var(--sw-approval-flow-edge)',
                        },
                    },
                },
            },
            items: [{ id: port, group: 'output' }],
        },
        markup: [
            { tagName: 'rect', selector: 'body' },
            canvasIconMarkup,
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
            symbol: BRANCH_ICON,
            icon: { 'data-approval-node-icon': 'regular-sitemap' },
            label: {
                refX: 36,
                refY: description ? 16 : 26,
                textAnchor: 'start',
                textVerticalAnchor: 'middle',
                textWrap: { text: title, width: BRANCH_WIDTH - 48, height: 19, ellipsis: true },
                fontSize: 13,
                fontWeight: 600,
                fill: 'var(--color-text-primary-default)',
                pointerEvents: 'none',
            },
            description: {
                refX: 36,
                refY: 35,
                textAnchor: 'start',
                textVerticalAnchor: 'middle',
                textWrap: { text: description, width: BRANCH_WIDTH - 48, height: 17, ellipsis: true },
                fontSize: 12,
                fill: 'var(--color-text-secondary-default)',
                pointerEvents: 'none',
            },
            root: { title: [title, description].filter(Boolean).join('\n') },
        },
    };
}

type Point = { x: number; y: number };
type BranchTap = { x: number; port: string; taken: boolean };

function branchConnector(
    id: string,
    source: Point,
    target: Point,
    { taken, branch }: { taken: boolean; branch?: { owner: string; output: string } },
): EdgeMetadata {
    return {
        id,
        source,
        target,
        shape: 'edge',
        router: 'normal',
        connector: 'normal',
        data: branch,
        zIndex: 0,
        attrs: {
            root: { pointerEvents: branch ? 'auto' : 'none', 'data-traversed': taken },
            wrap: { pointerEvents: branch ? 'stroke' : 'none' },
            line: {
                targetMarker: null,
                stroke: 'var(--sw-approval-flow-edge)',
                strokeWidth: 'var(--sw-approval-flow-edge-width)',
                strokeLinecap: 'butt',
                pointerEvents: 'none',
            },
        },
    };
}

// Partition the rail at the trunk and each tap. No two paths paint the same horizontal segment.
function branchRail(owner: string, origin: Point, cardY: number, taps: BranchTap[]): EdgeMetadata[] {
    const y = (origin.y + cardY) / 2;
    const takenTaps = taps.filter((tap) => tap.taken).map((tap) => tap.x);
    const first = Math.min(origin.x, ...takenTaps);
    const last = Math.max(origin.x, ...takenTaps);
    const edges = [branchConnector('trunk:' + owner, origin, { x: origin.x, y }, { taken: takenTaps.length > 0 })];
    const junctions = [...new Set([origin.x, ...taps.map((tap) => tap.x)])].sort((a, b) => a - b);
    for (let index = 1; index < junctions.length; index += 1) {
        const left = junctions[index - 1];
        const right = junctions[index];
        edges.push(
            branchConnector(
                'rail:' + JSON.stringify([owner, index]),
                { x: left, y },
                { x: right, y },
                { taken: first <= left && right <= last },
            ),
        );
    }
    for (const { x, port, taken } of taps) {
        edges.push(
            branchConnector(
                'tap:' + JSON.stringify([owner, port]),
                { x, y },
                { x, y: cardY },
                {
                    taken,
                    branch: { owner, output: port },
                },
            ),
        );
    }
    return edges;
}

type DesignNode = ApprovalCanvasGraph['nodes'][number];
type Connection = ApprovalCanvasGraph['connections'][number];

interface OutputLane {
    port: string;
    paths: Connection[];
    child?: DesignNode;
    width: number;
}

function branchLanes(document: ApprovalCanvasGraph, views: Record<string, ApprovalNodeView>) {
    const nodes = new Map(document.nodes.map((node) => [node.id, node]));
    const incoming = new Map<string, Connection[]>();
    const outgoing = new Map<string, Connection[]>();
    for (const edge of document.connections) {
        const entries = incoming.get(edge.target) ?? [];
        entries.push(edge);
        incoming.set(edge.target, entries);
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
            const entries = target ? incoming.get(target.id) : undefined;
            const child =
                target &&
                widths.has(target.id) &&
                target.position.y > node.position.y &&
                entries?.every((edge) => edge.source === node.id)
                    ? target
                    : undefined;
            const width = child && entries?.length === 1 ? widths.get(child.id) : undefined;
            return { port, paths, child, width: width ?? LANE_WIDTH };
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

function layoutRows(document: ApprovalCanvasGraph, cells: Cells) {
    const rows = new Map<number, RowEntry[]>();
    document.nodes.forEach((node, index) => {
        const row = rows.get(node.position.y) ?? [];
        row.push({ node, cell: cells.nodes[index] });
        rows.set(node.position.y, row);
    });
    return [...rows.entries()].sort(([a], [b]) => a - b);
}

function positionRow(row: RowEntry[], centers: Map<string, number[]>, y: number): RowEntry[] {
    const positions = row.map(({ node, cell }) => {
        const anchors = centers.get(node.id);
        const width = cell.width ?? 0;
        const center = anchors ? anchors.reduce((sum, x) => sum + x, 0) / anchors.length : node.position.x + width / 2;
        return { node, cell, center, width };
    });
    positions.sort((a, b) => a.center - b.center);

    // Lane centers are preferred positions. Adjacent cards must also fit at their actual widths.
    let nextLeft = -Infinity;
    for (const { node, cell, center, width } of positions) {
        cell.x = Math.max(nextLeft, center - width / 2);
        cell.y = y;
        if (centers.has(node.id)) {
            cell.data = { autoPositioned: true };
        }
        nextLeft = cell.x + width + NODE_GAP;
    }
    return positions;
}

/** Project ordered outputs and their owned paths without changing the saved graph. @private */
export function layoutBranchRows(
    cells: Cells,
    document: ApprovalCanvasGraph,
    views: Record<string, ApprovalNodeView>,
    taken: ReadonlySet<string>,
): void {
    if (document.meta.editingMode !== 'oa' || !Object.values(views).some((view) => view.outputOrder?.length)) {
        return;
    }
    const { widths, lanes } = branchLanes(document, views);
    const edges = new Map(document.connections.map((edge, index) => [edge.id, cells.edges[index]]));
    const centers = new Map<string, number[]>();

    function renderOutput(node: DesignNode, lane: OutputLane, center: number, y: number): BranchTap {
        const { port, child, paths } = lane;
        if (child) {
            const anchors = centers.get(child.id) ?? [];
            anchors.push(center);
            centers.set(child.id, anchors);
        }
        const view = views[node.id];
        const branch = {
            owner: node.id,
            port,
            title: view.outputLabels?.[port] ?? port,
            description: view.outputDescriptions?.[port] ?? '',
        };
        const card = branchCard(branch, center, y);
        cells.nodes.push(card);
        for (const path of paths) {
            const edge = edges.get(path.id);
            if (edge) {
                edge.source = { cell: String(card.id), port };
                edge.labels = [];
            }
        }
        return { x: center, port, taken: paths.some((path) => taken.has(path.id)) };
    }

    function placeRow(row: RowEntry[], y: number): boolean {
        let rowEnd = -Infinity;
        for (const { node, cell } of positionRow(row, centers, y)) {
            const center = (cell.x ?? 0) + (cell.width ?? 0) / 2;
            const outputs = lanes.get(node.id) ?? [];
            if (!views[node.id]?.outputOrder?.length) {
                const child = outputs[0]?.child;
                if (child && (centers.has(node.id) || cell.x !== node.position.x)) {
                    centers.set(child.id, [center]);
                }
                continue;
            }
            const width = widths.get(node.id) ?? LANE_WIDTH;
            let left = Math.max(rowEnd, center - width / 2);
            const cardY = y + 116;
            const taps: BranchTap[] = [];
            for (const lane of outputs) {
                taps.push(renderOutput(node, lane, left + lane.width / 2, cardY));
                left += lane.width;
            }
            const origin = { x: center, y: y + (cell.height ?? 0) };
            cells.edges.push(...branchRail(node.id, origin, cardY, taps));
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
