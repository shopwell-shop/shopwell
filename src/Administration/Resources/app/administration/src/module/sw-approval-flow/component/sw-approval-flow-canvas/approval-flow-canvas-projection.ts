/** @sw-package framework */
import type { EdgeMetadata, Graph, NodeMetadata, PointLike } from '@antv/x6';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import type { ApprovalDesignNode } from '../../designer/approval-editor-session';
import type { ApprovalDesignGraph, ApprovalRoutePreview } from '../../service/approval-flow-design.api.service';

const NODE_HEIGHT = 72;
const NODE_ACTION_SIZE = 28;
const NODE_WIDTH = 284;
const FREE_NODE_WIDTH = 204;
const TERMINAL_WIDTH = 180;
const TERMINAL_INSET = 15;
const SHARED_INPUT_SPAN = 36;
const TEXT = 'var(--color-text-primary-default)';
const MUTED_TEXT = 'var(--color-text-secondary-default)';
const ATTENTION = 'var(--color-text-attention-default)';
const NODE_FILL = 'var(--color-background-primary-default)';
const NODE_STROKE = 'var(--color-border-primary-default)';
const CONNECTION_STROKE = 'var(--sw-approval-flow-edge)';
const SELECTION_STROKE = 'var(--color-interaction-primary-default)';
const LABEL_STYLE = {
    refX: 0,
    refY: 0,
    textAnchor: 'start',
    textVerticalAnchor: 'middle',
    fontFamily: 'inherit',
};
const NODE_MARKUP = [
    { tagName: 'rect', selector: 'body' },
    { tagName: 'rect', selector: 'mark' },
    {
        tagName: 'foreignObject',
        selector: 'symbol',
        children: [
            {
                tagName: 'div',
                ns: 'http://www.w3.org/1999/xhtml',
                selector: 'icon',
                className: 'sw-approval-flow-designer__node-icon',
            },
        ],
    },
    { tagName: 'text', selector: 'title' },
    { tagName: 'text', selector: 'summary' },
    { tagName: 'path', selector: 'chevron' },
];
const NODE_ACTIONS_MARKUP = {
    tagName: 'g',
    selector: 'actions',
    children: [
        { tagName: 'rect', selector: 'actionsBackground' },
        { tagName: 'path', selector: 'actionsIcon' },
    ],
};

function nodeCell(id: string): string {
    return `node:${id}`;
}

function connectionCell(id: string): string {
    return `connection:${id}`;
}

function terminalAttributes(view: ApprovalNodeView, hasActions: boolean): NodeMetadata['attrs'] {
    const left = (NODE_WIDTH - TERMINAL_WIDTH) / 2;
    const middle = NODE_HEIGHT / 2;

    return {
        body: {
            x: left,
            y: TERMINAL_INSET,
            refWidth: TERMINAL_WIDTH - NODE_WIDTH,
            refHeight: -TERMINAL_INSET * 2,
            rx: 21,
            fill: NODE_FILL,
            stroke: NODE_STROKE,
            cursor: 'pointer',
            'data-approval-node': 'terminal',
        },
        title: {
            ...LABEL_STYLE,
            x: left + 35,
            y: middle,
            text: view.title,
            fill: TEXT,
            fontSize: 13,
            fontWeight: 600,
        },
        summary: {
            ...LABEL_STYLE,
            x: left + 83,
            y: middle,
            text: view.summary ?? '',
            fill: MUTED_TEXT,
            fontSize: 12,
            textWrap: { width: hasActions ? 62 : 84, height: 19, ellipsis: true },
        },
    };
}

function stepAttributes(view: ApprovalNodeView, width: number): NodeMetadata['attrs'] {
    return {
        body: {
            width,
            height: NODE_HEIGHT,
            rx: 12,
            fill: NODE_FILL,
            stroke: NODE_STROKE,
            cursor: 'pointer',
            class: 'sw-approval-flow-designer__node-card',
            'data-approval-node': 'step',
        },
        mark: {
            x: 15,
            y: 18,
            width: 36,
            height: 36,
            rx: 10,
            fill: 'color-mix(in srgb, var(--color-interaction-primary-default) 12%, var(--color-background-primary-default))',
            stroke: 'none',
        },
        title: {
            ...LABEL_STYLE,
            x: 64,
            y: view.summary ? 26 : 36,
            text: view.title,
            fill: TEXT,
            fontSize: 14,
            fontWeight: 600,
            textWrap: { width: width - 98, height: 21, ellipsis: true },
        },
        summary: {
            ...LABEL_STYLE,
            x: 64,
            y: 48,
            text: view.summary ?? '',
            fill: view.tone === 'attention' ? ATTENTION : MUTED_TEXT,
            fontSize: 12,
            // X6 measures wrapped SVG text on a canvas, outside the inherited font context.
            fontFamily: 'system-ui, sans-serif',
            lineHeight: '18px',
            textWrap: { width: width - 98, height: 18, ellipsis: true },
        },
        chevron: {
            d: `M ${width - 24} 31 l 5 5 l -5 5`,
            fill: 'none',
            stroke: CONNECTION_STROKE,
            strokeWidth: 1.25,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
        },
    };
}

function projectNode(
    node: ApprovalDesignNode,
    view: ApprovalNodeView,
    vertical: boolean,
    actionLabel?: string,
): NodeMetadata {
    const width = vertical ? NODE_WIDTH : FREE_NODE_WIDTH;
    const terminal = vertical && view.shape === 'terminal';
    const inset = terminal ? TERMINAL_INSET : 0;
    const iconSize = terminal ? 16 : 18;

    const attrs = terminal ? terminalAttributes(view, Boolean(actionLabel)) : stepAttributes(view, width);
    const right = terminal ? (width + TERMINAL_WIDTH) / 2 : width;
    const actions = actionLabel ? nodeActionAttributes(node.id, actionLabel, right) : {};

    return {
        id: nodeCell(node.id),
        shape: 'rect',
        x: node.position.x,
        y: node.position.y,
        width,
        height: NODE_HEIGHT,
        markup: actionLabel ? [...NODE_MARKUP, NODE_ACTIONS_MARKUP] : NODE_MARKUP,
        attrs: {
            ...attrs,
            ...actions,
            root: { title: view.summary ?? view.title },
            symbol: {
                x: terminal ? (width - TERMINAL_WIDTH) / 2 + 12 : 24,
                y: (NODE_HEIGHT - iconSize) / 2,
                width: iconSize,
                height: iconSize,
                'pointer-events': 'none',
            },
            icon: { 'data-approval-node-icon': view.icon ?? 'regular-square' },
            body: {
                ...attrs?.body,
                role: 'button',
                tabindex: 0,
                'aria-label': view.title,
                'aria-description': view.summary,
                'data-approval-select': node.id,
            },
        },
        ports: {
            groups: {
                input: {
                    position: vertical ? { name: 'top', args: { dy: inset } } : 'left',
                    attrs: { circle: { r: 3.5, magnet: 'passive', fill: NODE_FILL, stroke: CONNECTION_STROKE } },
                },
                output: {
                    position: vertical ? { name: 'bottom', args: { dy: -inset } } : 'right',
                    attrs: { circle: { r: 3.5, magnet: true, fill: NODE_FILL, stroke: CONNECTION_STROKE } },
                },
            },
            items: node.ports.map((port) => ({ id: port.id, group: port.direction })),
        },
    };
}

/** @private */
export function insertionButton(id: string, label: string, onInsert: (id: string, anchor: SVGElement) => void) {
    return {
        name: 'button',
        args: {
            distance: 0.5,
            markup: [
                {
                    tagName: 'circle',
                    attrs: {
                        r: 12,
                        fill: NODE_FILL,
                        stroke: SELECTION_STROKE,
                        strokeWidth: 1,
                        cursor: 'pointer',
                        role: 'button',
                        tabindex: 0,
                        'aria-label': label,
                        'data-approval-insert': id,
                    },
                },
                {
                    tagName: 'path',
                    attrs: {
                        d: 'M -5 0 H 5 M 0 -5 V 5',
                        fill: 'none',
                        stroke: SELECTION_STROKE,
                        strokeWidth: 1.5,
                        strokeLinecap: 'round',
                        pointerEvents: 'none',
                    },
                },
            ],
            onClick: ({ e }: { e: { target: SVGElement } }) => onInsert(id, e.target),
        },
    };
}

function nodeActionAttributes(id: string, label: string, right: number): NodeMetadata['attrs'] {
    const x = right - NODE_ACTION_SIZE - 8;
    const y = (NODE_HEIGHT - NODE_ACTION_SIZE) / 2;

    return {
        actions: {
            transform: `translate(${x} ${y})`,
            role: 'button',
            tabindex: 0,
            'aria-label': label,
            'aria-expanded': 'false',
            'data-approval-node-actions': id,
        },
        actionsBackground: {
            width: NODE_ACTION_SIZE,
            height: NODE_ACTION_SIZE,
            rx: 6,
            fill: NODE_FILL,
            stroke: 'none',
        },
        actionsIcon: {
            d: 'M 8 14 h .01 M 14 14 h .01 M 20 14 h .01',
            stroke: 'var(--color-icon-secondary-default)',
            strokeWidth: 2.5,
            strokeLinecap: 'round',
            pointerEvents: 'none',
        },
    };
}

/** @private */
export const APPROVAL_BRANCH_ROUTER = 'approval-flow-vertical-branch';

/**
 * Midpoint bend for facing top and bottom ports, as in React Flow's smooth step routing.
 * @private
 */
export function branchBendPoints(source: PointLike, target: PointLike): PointLike[] {
    if (source.x === target.x) {
        return [];
    }

    const middleY = (source.y + target.y) / 2;

    return [
        { x: source.x, y: middleY },
        { x: target.x, y: middleY },
    ];
}

function sharedInputOffsets(document: ApprovalDesignGraph): Map<string, number> {
    const inputConnections = new Map<string, ApprovalDesignGraph['connections']>();
    const positions = new Map(document.nodes.map((node) => [node.id, node.position.x]));

    for (const edge of document.connections) {
        const key = JSON.stringify([edge.target, edge.targetPort]);
        const connections = inputConnections.get(key) ?? [];
        connections.push(edge);
        inputConnections.set(key, connections);
    }

    const offsets = new Map<string, number>();
    for (const connections of inputConnections.values()) {
        if (connections.length < 2) {
            continue;
        }

        connections.sort((left, right) => (positions.get(left.source) ?? 0) - (positions.get(right.source) ?? 0));
        connections.forEach((connection, index) => {
            const offset = SHARED_INPUT_SPAN * (index / (connections.length - 1) - 0.5);
            offsets.set(connection.id, offset);
        });
    }

    return offsets;
}

function branchLabel(text: string, straight: boolean) {
    return {
        position: straight ? { distance: 0.5, offset: { x: 20, y: 0 } } : { distance: 0.68, offset: { x: 0, y: -24 } },
        attrs: {
            label: { text, fill: MUTED_TEXT, fontSize: 12, textAnchor: straight ? 'start' : 'middle' },
            body: { fill: 'var(--color-background-secondary-default)' },
        },
    };
}

/** @private */
export function projectGraph(
    document: ApprovalDesignGraph,
    views: Record<string, ApprovalNodeView>,
    {
        addButton,
        nodeActions,
        preview,
    }: {
        addButton?: (id: string) => ReturnType<typeof insertionButton>;
        nodeActions?: { ids: string[]; label: string };
        preview?: ApprovalRoutePreview | null;
    } = {},
): { nodes: NodeMetadata[]; edges: EdgeMetadata[] } {
    const vertical = document.meta.editingMode === 'oa';
    const actionIds = new Set(nodeActions?.ids);
    const reached = new Map(preview?.steps.map((step) => [step.nodeId, step]));
    const connections = new Set(preview?.steps.flatMap((step) => step.connectionIds ?? []));
    const nodes = document.nodes.map((node) => {
        const cell = projectNode(
            node,
            views[node.id] ?? { title: node.type },
            vertical,
            actionIds.has(node.id) ? nodeActions?.label : undefined,
        );
        if (preview && cell.attrs) {
            const step = reached.get(node.id);
            cell.attrs.root.opacity = step ? 1 : 0.4;
            if (step?.problem) {
                cell.attrs.body.fill = 'var(--color-background-critical-default)';
            }
        }

        return cell;
    });
    const offsets = vertical ? sharedInputOffsets(document) : new Map<string, number>();
    const outgoing = new Map<string, number>();
    for (const edge of document.connections) {
        outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + 1);
    }

    const columns = new Map(document.nodes.map((node) => [node.id, node.position.x]));
    const edges = document.connections.map((edge): EdgeMetadata => {
        const label = views[edge.source]?.outputLabels?.[edge.sourcePort];
        const offset = offsets.get(edge.id);
        const branch = vertical && (offset !== undefined || (outgoing.get(edge.source) ?? 0) > 1);

        const straight = vertical && columns.get(edge.source) === columns.get(edge.target);

        return {
            id: connectionCell(edge.id),
            shape: 'edge',
            attrs: preview ? { root: { opacity: connections.has(edge.id) ? 1 : 0.25 } } : undefined,
            source: { cell: nodeCell(edge.source), port: edge.sourcePort },
            target: {
                cell: nodeCell(edge.target),
                port: edge.targetPort,
                ...(offset === undefined
                    ? {}
                    : {
                          anchor: { name: 'center', args: { dx: offset } },
                          connectionPoint: 'anchor',
                      }),
            },
            router: branch ? APPROVAL_BRANCH_ROUTER : 'orth',
            connector: { name: 'rounded', args: { radius: 8 } },
            labels: label ? [branchLabel(label, straight)] : undefined,
            tools: addButton ? [addButton(edge.id)] : undefined,
        };
    });

    return { nodes, edges };
}

/** @private */
export function applySelection(canvas: Graph, nodeId: string | null, connectionId: string | null): void {
    for (const node of canvas.getNodes()) {
        const selected = node.id === nodeCell(nodeId ?? '');
        node.attr('body/stroke', selected ? 'var(--color-border-brand-selected)' : NODE_STROKE);
        node.attr('body/strokeWidth', selected ? 2 : 1.5);
        node.attr('body/aria-pressed', selected ? 'true' : 'false');
        canvas.findViewByCell(node)?.container.classList.toggle('sw-approval-flow-designer__selected-node', selected);
    }
    for (const edge of canvas.getEdges()) {
        const selected = edge.id === connectionCell(connectionId ?? '');
        edge.attr('line/stroke', selected ? SELECTION_STROKE : CONNECTION_STROKE);
        edge.attr('line/strokeWidth', selected ? 3 : 1.5);
    }
}
