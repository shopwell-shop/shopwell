/** @sw-package framework */
import { useEventListener } from '@vueuse/core';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Graph, routerPresets } from '@antv/x6';
import type { Edge, EventArgs } from '@antv/x6';
import { useI18n } from 'vue-i18n';
import type { PropType } from 'vue';
import type { ApprovalDesignGraph, ApprovalRoutePreview } from '../../service/approval-flow-design.api.service';
import type { ApprovalNodeView } from '../../designer/approval-designer.service';
import type { ApprovalConnectionEndpoints } from '../../designer/approval-editor-session';
import { canConnect } from '../../designer/approval-editor-session';
import {
    APPROVAL_BRANCH_ROUTER,
    applySelection,
    branchBendPoints,
    insertionButton,
    projectGraph,
} from './approval-flow-canvas-projection';
import { renderCanvasIcons } from './approval-flow-canvas-icons';
import template from './sw-approval-flow-canvas.html.twig';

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

function createCanvas(viewport: HTMLElement, document: () => ApprovalDesignGraph, canEdit: () => boolean): Graph {
    return new Graph({
        container: viewport,
        autoResize: true,
        panning: true,
        mousewheel: { enabled: true, modifiers: ['ctrl', 'meta'], minScale: 0.3, maxScale: 2 },
        interacting: () => ({ nodeMovable: canEdit(), edgeMovable: false, arrowheadMovable: false }),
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
                    source: sourceCell.id.slice('node:'.length),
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
        source: edge.getSourceCellId().slice('node:'.length),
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

function useCanvasControls(
    props: {
        document: ApprovalDesignGraph;
        views: Record<string, ApprovalNodeView>;
        canInsert: boolean;
        nodeActionIds: string[];
        preview: ApprovalRoutePreview | null;
    },
    actions: {
        insertNode: (id: string, anchor: SVGElement) => void;
        openNodeActions: (id: string, anchor: SVGElement) => void;
        selectNode(id: string): void;
    },
) {
    const { t } = useI18n();

    const cells = computed<ReturnType<typeof projectGraph>>((previous) => {
        const projection = projectGraph(props.document, props.views, {
            addButton: props.canInsert
                ? (id) => insertionButton(id, t('sw-approval-flow.designer.addNode'), actions.insertNode)
                : undefined,
            nodeActions: { ids: props.nodeActionIds, label: t('global.sw-data-grid.actionsMenu') },
            preview: props.preview,
        });

        return previous && JSON.stringify(previous) === JSON.stringify(projection) ? previous : projection;
    });

    function onCanvasKeydown(event: KeyboardEvent): void {
        if (!(event.target instanceof SVGElement) || (event.key !== 'Enter' && event.key !== ' ')) {
            return;
        }

        const insertion = event.target.getAttribute('data-approval-insert');
        const nodeActions = event.target.getAttribute('data-approval-node-actions');
        const selection = event.target.getAttribute('data-approval-select');
        if (insertion === null && nodeActions === null && selection === null) {
            return;
        }

        event.preventDefault();
        if (insertion !== null) {
            actions.insertNode(insertion, event.target);
        } else if (nodeActions !== null) {
            actions.openNodeActions(nodeActions, event.target);
        } else if (selection !== null) {
            actions.selectNode(selection);
        }
    }

    function onNodeClick({ e, node }: EventArgs['node:click']): void {
        const id = node.id.slice('node:'.length);
        const target: unknown = e.target;
        const anchor = target instanceof Element ? target.closest('[data-approval-node-actions]') : null;
        if (anchor instanceof SVGElement) {
            actions.openNodeActions(id, anchor);
        } else {
            actions.selectNode(id);
        }
    }

    return { cells, onKeydown: onCanvasKeydown, onNodeClick };
}

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,

    props: {
        document: { type: Object as PropType<ApprovalDesignGraph>, required: true },
        views: { type: Object as PropType<Record<string, ApprovalNodeView>>, required: true },
        preview: { type: Object as PropType<ApprovalRoutePreview | null>, default: null },
        canInsert: { type: Boolean, default: false },
        nodeActionIds: { type: Array as PropType<string[]>, default: () => [] },
        selectedId: { type: String, default: null },
        selectedConnection: { type: String, default: null },
        readOnly: { type: Boolean, default: false },
    },

    emits: [
        'select-node',
        'select-connection',
        'move-node',
        'connect',
        'insert-node',
        'open-node-actions',
    ],

    setup(props, { emit, expose }) {
        const viewport = ref<HTMLElement>();
        let canvas: Graph | undefined;
        let viewWidth = 0;
        let disposeIcons: (() => void) | undefined;

        const { cells, onKeydown, onNodeClick } = useCanvasControls(props, {
            insertNode: (id, anchor) => emit('insert-node', id, anchor),
            openNodeActions: (id, anchor) => emit('open-node-actions', id, anchor),
            selectNode: (id) => emit('select-node', id),
        });

        function onConnectionClick({ edge }: EventArgs['edge:click']): void {
            emit('select-connection', edge.id.slice('connection:'.length));
        }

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

        function onNodeMoved({ node }: EventArgs['node:moved']): void {
            emit('move-node', node.id.slice('node:'.length), node.position());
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

        function updateSelection(): void {
            if (canvas) {
                applySelection(canvas, props.selectedId, props.selectedConnection);
            }
        }

        function renderGraph(): void {
            canvas?.fromJSON(cells.value);
            updateSelection();
        }

        watch(cells, renderGraph);
        watch(() => [props.selectedId, props.selectedConnection], updateSelection);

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
            fitCanvas(canvas, props.document.meta.editingMode === 'oa');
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
        });

        return { viewport };
    },
});
