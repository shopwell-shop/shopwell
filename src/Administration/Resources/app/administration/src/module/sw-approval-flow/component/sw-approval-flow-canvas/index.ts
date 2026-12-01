/** @sw-package framework */
import { useEventListener } from '@vueuse/core';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Graph, routerPresets } from '@antv/x6';
import type { Edge, EventArgs } from '@antv/x6';
import { useI18n } from 'vue-i18n';
import type { PropType } from 'vue';
import type { ApprovalCanvasGraph } from '../../approval-flow-design.types';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import type { ApprovalConnectionEndpoints } from '../../designer/approval-editor-session';
import { canConnect } from '../../designer/approval-editor-session';
import {
    APPROVAL_BRANCH_ROUTER,
    APPROVAL_JOIN_ROUTER,
    applySelection,
    branchBendPoints,
    projectGraph,
} from './approval-flow-canvas-projection';
import { connectionTools } from './approval-connection-tools';
import { renderCanvasIcons } from './approval-flow-canvas-icons';
import template from './sw-approval-flow-canvas.html.twig';
import './sw-approval-flow-canvas.scss';

Graph.registerRouter(
    APPROVAL_BRANCH_ROUTER,
    (vertices, _options, view) => {
        const { sourceAnchor, targetAnchor } = view;
        if (vertices.length > 0 || sourceAnchor.y >= targetAnchor.y) {
            return routerPresets.orth.call(view, vertices, {}, view);
        }

        return branchBendPoints(sourceAnchor, targetAnchor);
    },
    true,
);

Graph.registerRouter(
    APPROVAL_JOIN_ROUTER,
    (_vertices, _options, { sourceAnchor, targetAnchor }) =>
        sourceAnchor.x === targetAnchor.x ? [] : [{ x: sourceAnchor.x, y: targetAnchor.y }],
    true,
);

function createCanvas(viewport: HTMLElement, document: () => ApprovalCanvasGraph, canEdit: () => boolean): Graph {
    return new Graph({
        container: viewport,
        autoResize: true,
        panning: true,
        mousewheel: { enabled: true, modifiers: ['ctrl', 'meta'], minScale: 0.3, maxScale: 2 },
        interacting: ({ cell }) => ({
            nodeMovable: canEdit() && !cell.getData<{ autoPositioned?: boolean }>()?.autoPositioned,
            edgeMovable: false,
            edgeLabelMovable: false,
            arrowheadMovable: false,
        }),
        connecting: {
            allowBlank: false,
            allowNode: false,
            allowLoop: false,
            allowEdge: false,
            highlight: true,
            router: 'orth',
            connector: { name: 'rounded', args: { radius: 8 } },
            validateMagnet: ({ magnet }) => canEdit() && magnet.getAttribute('port-group') === 'output',
            validateConnection: ({ sourceCell, targetCell, sourcePort, targetPort }) => {
                if (!canEdit() || !sourceCell || !targetCell || !sourcePort || !targetPort) {
                    return false;
                }

                return canConnect(document(), {
                    source: sourceCell.getData<{ owner?: string }>()?.owner ?? sourceCell.id.slice('node:'.length),
                    target: targetCell.id.slice('node:'.length),
                    sourcePort,
                    targetPort,
                });
            },
        },
    });
}

function connectionEndpoints(edge: Edge): ApprovalConnectionEndpoints | null {
    const sourcePort = edge.getSourcePortId();
    const targetPort = edge.getTargetPortId();
    if (!sourcePort || !targetPort) {
        return null;
    }

    return {
        source: edge.getSourceCell()?.getData<{ owner?: string }>()?.owner ?? edge.getSourceCellId().slice('node:'.length),
        target: edge.getTargetCellId().slice('node:'.length),
        sourcePort,
        targetPort,
    };
}

function fitCanvas(canvas: Graph, alignTop = false): void {
    canvas.zoomToFit({ padding: 48, maxScale: 1 });
    if (alignTop) {
        const area = canvas.getContentArea();
        canvas.positionPoint({ x: area.center.x, y: area.y }, '50%', 88);
    }
}

function focusCanvasCell(canvas: Graph | undefined, kind: 'node' | 'connection', id: string): void {
    const cell = canvas?.getCellById(`${kind}:${id}`);
    if (cell) {
        canvas?.centerCell(cell);
    }
}

/** @private */
export interface ApprovalCanvasControls {
    focus(kind: 'node' | 'connection', id: string): void;
    fit(): void;
    zoom(delta: number): void;
}

interface CanvasActions {
    insertNode: (id: string, anchor: SVGElement) => void;
    openEdgeActions: (id: string, anchor: SVGElement) => void;
    openNodeActions: (id: string, anchor: SVGElement) => void;
    selectConnection(id: string): void;
    moveNode(id: string, position: ApprovalCanvasGraph['nodes'][number]['position']): void;
    selectNode: (id: string) => void;
    selectOutput(owner: string, port: string): void;
}

function handleCanvasKey(event: KeyboardEvent, actions: CanvasActions): void {
    if (!(event.target instanceof SVGElement) || (event.key !== 'Enter' && event.key !== ' ')) {
        return;
    }

    if (event.target.hasAttribute('data-approval-output')) {
        event.preventDefault();
        actions.selectOutput(
            event.target.getAttribute('data-approval-owner') ?? '',
            event.target.getAttribute('data-approval-output') ?? '',
        );
        return;
    }
    const triggers = [
        ['data-approval-insert', actions.insertNode],
        ['data-approval-node-actions', actions.openNodeActions],
        ['data-approval-edge-actions', actions.openEdgeActions],
        ['data-approval-select', actions.selectNode],
    ] as const;
    for (const [attribute, open] of triggers) {
        const id = event.target.getAttribute(attribute);
        if (id !== null) {
            event.preventDefault();
            open(id, event.target);
            return;
        }
    }
}

function useCanvasControls(
    props: {
        document: ApprovalCanvasGraph;
        views: Record<string, ApprovalNodeView>;
        canInsert: boolean;
        nodeActionIds: string[];
        edgeActionIds: string[];
        takenConnections?: string[];
    },
    actions: CanvasActions,
) {
    const { t } = useI18n();

    const cells = computed<ReturnType<typeof projectGraph>>((previous) => {
        const edgeActions = new Set(props.edgeActionIds);
        const insert = props.canInsert
            ? { label: t('sw-approval-flow.designer.addNode'), open: actions.insertNode }
            : undefined;
        const more = { label: t('sw-approval-flow.designer.connectionActions'), open: actions.openEdgeActions };
        const projection = projectGraph(props.document, props.views, {
            connectionTools: (id, distance) => connectionTools(id, distance, insert, edgeActions.has(id) ? more : undefined),
            takenConnections: props.takenConnections,
            nodeActions: { ids: props.nodeActionIds, label: t('global.sw-data-grid.actionsMenu') },
        });

        return previous && JSON.stringify(previous) === JSON.stringify(projection) ? previous : projection;
    });

    function onNodeClick({ e, node }: EventArgs['node:click']): void {
        const branch = node.getData<{ owner: string; output: string }>();
        if (branch?.output) {
            actions.selectOutput(branch.owner, branch.output);
            return;
        }
        const id = node.id.slice('node:'.length);
        const target: unknown = e.target;
        const anchor = target instanceof Element ? target.closest('[data-approval-node-actions]') : null;
        if (anchor instanceof SVGElement) {
            actions.openNodeActions(id, anchor);
        } else {
            actions.selectNode(id);
        }
    }

    function onConnectionClick({ edge, e }: EventArgs['edge:click']): void {
        const target = e.target instanceof Element ? e.target.closest('.x6-edge-label') : null;
        const owner = edge.getSourceCellId()?.slice('node:'.length);
        const port = edge.getSourcePortId();
        if (target && owner && port && props.views[owner]?.outputOrder?.includes(port)) {
            actions.selectOutput(owner, port);
            return;
        }
        const branch = edge.getData<{ owner: string; output: string }>();
        if (branch?.output) {
            actions.selectOutput(branch.owner, branch.output);
            return;
        }
        if (edge.id.startsWith('connection:')) {
            actions.selectConnection(edge.id.slice('connection:'.length));
        }
    }

    function onNodeMoved({ node }: EventArgs['node:moved']): void {
        const id = node.id.slice('node:'.length);
        const original = props.document.nodes.find((item) => item.id === id);
        const projected = cells.value.nodes.find((item) => item.id === node.id);
        if (original && projected) {
            actions.moveNode(id, {
                x: original.position.x + node.position().x - (projected.x ?? 0),
                y: original.position.y + node.position().y - (projected.y ?? 0),
            });
        }
    }

    return {
        cells,
        onKeydown: (event: KeyboardEvent) => handleCanvasKey(event, actions),
        onNodeClick,
        onConnectionClick,
        onNodeMoved,
    };
}

function useCanvasSelection(
    props: {
        selectedId: string | null;
        selectedConnection: string | null;
        selectedOutput?: string;
        progress?: Record<string, string>;
        takenOutputs?: Record<string, string[]>;
    },
    getCanvas: () => Graph | undefined,
) {
    function update(): void {
        const canvas = getCanvas();
        if (!canvas) {
            return;
        }
        applySelection(canvas, props.selectedId, props.selectedConnection, props.selectedOutput);
        if (!props.progress) {
            return;
        }
        for (const node of canvas.getNodes()) {
            const branch = node.getData<{ owner: string; output: string }>();
            let state = props.progress[node.id.slice('node:'.length)] ?? 'unvisited';
            if (branch?.output) {
                state = props.takenOutputs?.[branch.owner]?.includes(branch.output) ? 'completed' : 'unvisited';
            }
            node.attr('body/data-progress', state);
        }
    }

    watch(
        () => [
            props.selectedId,
            props.selectedConnection,
            props.selectedOutput,
            props.progress,
            props.takenOutputs,
        ],
        update,
    );
    return update;
}

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,

    props: {
        document: { type: Object as PropType<ApprovalCanvasGraph>, required: true },
        views: { type: Object as PropType<Record<string, ApprovalNodeView>>, required: true },
        canInsert: { type: Boolean, default: false },
        edgeActionIds: { type: Array as PropType<string[]>, default: () => [] },
        nodeActionIds: { type: Array as PropType<string[]>, default: () => [] },
        selectedId: { type: String, default: null },
        selectedOutput: { type: String, default: undefined },
        selectedConnection: { type: String, default: null },
        readOnly: { type: Boolean, default: false },
        progress: { type: Object as PropType<Record<string, string>>, default: undefined },
        takenConnections: { type: Array as PropType<string[]>, default: undefined },
        takenOutputs: { type: Object as PropType<Record<string, string[]>>, default: undefined },
    },

    emits: [
        'select-node',
        'select-output',
        'select-connection',
        'move-node',
        'connect',
        'insert-node',
        'open-node-actions',
        'open-edge-actions',
    ],

    setup(props, { emit, expose }) {
        const viewport = ref<HTMLElement>();
        let canvas: Graph | undefined;
        let viewWidth = 0;
        let disposeIcons: (() => void) | undefined;

        const { cells, onKeydown, onNodeClick, onConnectionClick, onNodeMoved } = useCanvasControls(props, {
            insertNode: (id, anchor) => emit('insert-node', id, anchor),
            openEdgeActions: (id, anchor) => emit('open-edge-actions', id, anchor),
            openNodeActions: (id, anchor) => emit('open-node-actions', id, anchor),
            selectNode: (id) => emit('select-node', id),
            selectConnection: (id) => emit('select-connection', id),
            moveNode: (id, position) => emit('move-node', id, position),
            selectOutput: (id, port) => emit('select-output', id, port),
        });

        function onResize({ width }: EventArgs['resize']): void {
            if (canvas && viewWidth) {
                const { tx, ty } = canvas.translate();
                canvas.translate(tx + (width - viewWidth) / 2, ty);
            }

            viewWidth = width;
        }

        function onBlankClick(): void {
            emit('select-node', null);
        }

        function onEdgeConnected({ edge, isNew }: EventArgs['edge:connected']): void {
            if (isNew) {
                const endpoints = connectionEndpoints(edge);
                canvas?.removeCell(edge);
                if (endpoints) {
                    emit('connect', endpoints);
                }
            }
        }

        const updateSelection = useCanvasSelection(props, () => canvas);

        function renderGraph(): void {
            canvas?.fromJSON(cells.value);
            updateSelection();
        }

        watch(cells, renderGraph);
        useEventListener(viewport, 'keydown', onKeydown);

        onMounted(() => {
            const container = viewport.value as HTMLElement;
            const canEdit = () => !props.readOnly;
            canvas = createCanvas(container, () => props.document, canEdit);
            disposeIcons = renderCanvasIcons(canvas, container);
            viewWidth = container.clientWidth;
            canvas.on('resize', onResize);
            canvas.on('node:click', onNodeClick);
            canvas.on('edge:click', onConnectionClick);
            canvas.on('blank:click', onBlankClick);
            canvas.on('node:moved', onNodeMoved);
            canvas.on('edge:connected', onEdgeConnected);
            renderGraph();
            fitCanvas(canvas, !props.progress && props.document.meta.editingMode === 'oa');
            const current = Object.entries(props.progress ?? {}).find(([, state]) => state === 'current');
            if (current && canvas.zoom() < 0.65) {
                canvas.zoomTo(0.8);
                focusCanvasCell(canvas, 'node', current[0]);
            }
        });

        onBeforeUnmount(() => {
            canvas?.off('resize', onResize);
            canvas?.off('node:click', onNodeClick);
            canvas?.off('edge:click', onConnectionClick);
            canvas?.off('blank:click', onBlankClick);
            canvas?.off('node:moved', onNodeMoved);
            canvas?.off('edge:connected', onEdgeConnected);
            disposeIcons?.();
            canvas?.dispose();
        });

        expose({
            focus: (kind: 'node' | 'connection', id: string) => focusCanvasCell(canvas, kind, id),
            fit: () => canvas?.zoomToFit({ padding: 48, maxScale: 1 }),
            zoom: (delta: number) => canvas?.zoom(delta, { minScale: 0.3, maxScale: 2 }),
        } satisfies ApprovalCanvasControls);

        return { viewport };
    },
});
