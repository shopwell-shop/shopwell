/** @sw-package framework */
import { connectedGraph } from '../page/sw-approval-flow-designer/index.spec/fixtures';
import ApprovalDesignerService, { type ApprovalNodePresentation } from './approval-designer.service';
import { registerNodeDuplication } from './approval-duplicate-node.extension';

const command = 'approval:duplicate-node';
const type = 'example:review@2.0.0';

function reviewGraph() {
    const graph = connectedGraph();
    const review = graph.nodes[1];
    review.name = 'Budget review';
    review.type = 'example:review';
    review.typeVersion = '2.0.0';
    review.config = {
        assignees: [{ kind: 'example:supervisor' }],
        policy: { kind: 'core:all' },
        fields: [{ field: 'budget', access: 'editable' }],
    };
    review.extensions = { 'example:badge': { color: 'blue' } };
    const end = { ...review, id: 'done', type: 'core:end', ports: [...review.ports], position: { x: 0, y: 304 } };
    review.ports.push({ ...graph.nodes[0].ports[0], id: 'continue' });
    graph.nodes.push(end);
    graph.connections.push({
        ...graph.connections[0],
        id: 'next',
        source: review.id,
        sourcePort: 'continue',
        target: end.id,
    });
    graph.layout.nodes.push({ nodeId: review.id, width: 180, height: 72, collapsed: false });
    return graph;
}

function designerWith(presentation: Partial<ApprovalNodePresentation> = {}) {
    const designer = new ApprovalDesignerService();
    designer.registerNode(type, {
        settingsComponent: 'example-review',
        initialConfiguration: () => ({}),
        duplicable: true,
        ...presentation,
    });
    registerNodeDuplication(designer);
    return designer;
}

describe('duplicating a configured approval step', () => {
    it('inserts and selects an independent copy of an extension node in a single undoable edit', () => {
        const graph = reviewGraph();
        const session = designerWith().createSession(graph, {});
        const original = graph.nodes[1];
        const target = { nodeId: original.id };
        expect(session.actions('node-menu', target).map(({ name }) => name)).toContain(command);
        expect(session.runAction(command, target)).toBe(true);

        const { document, selection } = session.getState();
        const copy = document.nodes[3];
        expect(copy.id).not.toBe(original.id);
        expect(copy).toEqual({ ...original, id: copy.id, position: { x: 0, y: 304 } });
        expect(selection.nodeId).toBe(copy.id);
        expect(document.layout.nodes[1]).toEqual({ ...graph.layout.nodes[0], nodeId: copy.id });
        const nextConnectionId = document.connections[2].id;
        expect(graph.connections.map(({ id }) => id)).not.toContain(nextConnectionId);
        expect(document.connections).toEqual([
            graph.connections[0],
            { ...graph.connections[1], target: copy.id, targetPort: 'in' },
            { ...graph.connections[1], id: nextConnectionId, source: copy.id },
        ]);
        session.undo();
        expect(session.getState()).toMatchObject({ document: graph, canUndo: false });
        session.redo();
        expect(session.getState().document).toEqual(document);
        session.execute('approval:set-configuration', { id: copy.id, config: {} });
        expect(session.getState().document.nodes[1].config).toEqual(original.config);
        session.dispose();
    });

    it.each([
        'read-only',
        'opt-out',
        'restricted placement',
        'multiple outputs',
        'two successors',
        'no successor',
    ] as const)('omits the action and rejects direct commands for %s', (scenario) => {
        const graph = reviewGraph();
        const review = graph.nodes[1];
        if (scenario === 'multiple outputs') {
            review.ports.push({ ...review.ports[1], id: 'fallback' });
        }
        if (scenario === 'two successors') {
            graph.connections.push({ ...graph.connections[1], id: 'alternative', target: 'start' });
        }
        if (scenario === 'no successor') {
            graph.connections.pop();
        }
        const designer = designerWith({
            duplicable: scenario !== 'opt-out',
            picker: { when: (_, edgeId) => scenario !== 'restricted placement' || edgeId !== 'next' },
        });
        const session = designer.createSession(graph, { canEdit: () => scenario !== 'read-only' });
        expect(session.actions('node-menu', { nodeId: review.id }).map(({ name }) => name)).not.toContain(command);
        expect(session.execute(command, review.id)).toBe(false);
        expect(session.getState()).toMatchObject({ document: graph, canUndo: false });
        session.dispose();
    });
});
