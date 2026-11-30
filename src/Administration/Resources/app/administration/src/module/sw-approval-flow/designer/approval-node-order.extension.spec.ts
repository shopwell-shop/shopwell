/** @sw-package framework */
import { connectedGraph } from '../page/sw-approval-flow-designer/index.spec/fixtures';
import ApprovalDesignerService, { type ApprovalNodePresentation } from './approval-designer.service';
import { registerNodeOrder } from './approval-node-order.extension';

const up = 'approval:move-node-up';
const down = 'approval:move-node-down';

function branchGraph() {
    const graph = connectedGraph();
    const [decision, finance] = graph.nodes;
    decision.type = 'example:decision';
    const input = finance.ports[0];
    const output = decision.ports[0];
    finance.ports = [input, output];
    finance.config = { assignees: [{ kind: 'example:finance' }] };
    const department = {
        ...finance,
        id: 'department',
        type: 'example:review',
        position: { x: 24, y: 304 },
        ports: [
            { ...input, id: 'request' },
            { ...output, id: 'continue' },
        ],
        config: { fields: [{ field: 'amount', access: 'editable' }] },
    };
    const end = {
        ...finance,
        id: 'end',
        type: 'core:end',
        ports: [{ ...input, cardinality: 'many' as const }],
        position: { x: 0, y: 456 },
    };
    graph.nodes.push(department, end);
    const entry = graph.connections[0];
    decision.ports = [output, { ...output, id: 'fallback' }];
    graph.connections.push(
        { ...entry, id: 'sibling', sourcePort: 'fallback', target: end.id },
        { ...entry, id: 'between', source: finance.id, target: department.id, targetPort: 'request' },
        { ...entry, id: 'after', source: department.id, sourcePort: 'continue', target: end.id },
    );
    entry.extensions = { 'example:branch-label': 'Over budget' };
    return graph;
}

function createDesigner(review: Partial<ApprovalNodePresentation> = {}) {
    const designer = new ApprovalDesignerService();
    const serial = { settingsComponent: 'review-settings', initialConfiguration: () => ({}), reorderable: true };
    designer.registerNode('core:approval@1.0.0', serial);
    designer.registerNode('example:review@1.0.0', { ...serial, ...review });
    registerNodeOrder(designer);
    return designer;
}

describe('reordering adjacent approval steps', () => {
    it.each([
        [up, 'department'],
        [down, 'approval'],
    ])('rewires the branch for %s in a single undoable edit', (command, id) => {
        const graph = branchGraph();
        const session = createDesigner().createSession(graph, {});
        session.selectNode(id);
        const target = { nodeId: id };
        expect(session.actions('node-menu', target).map(({ name }) => name)).toContain(command);
        expect(session.runAction(command, target)).toBe(true);

        const { document, selection } = session.getState();
        const [
            decision,
            finance,
            department,
            end,
        ] = graph.nodes;
        const [
            entry,
            sibling,
            between,
            after,
        ] = graph.connections;
        expect(document.connections).toEqual([
            { ...entry, target: department.id, targetPort: 'request' },
            sibling,
            { ...between, source: department.id, sourcePort: 'continue', target: finance.id, targetPort: 'in' },
            { ...after, source: finance.id, sourcePort: 'out' },
        ]);
        expect(document.nodes).toEqual([
            decision,
            { ...finance, position: department.position },
            { ...department, position: finance.position },
            end,
        ]);
        expect(selection.nodeId).toBe(id);
        expect(session.canRunAction(command, target)).toBe(false);
        session.undo();
        expect(session.getState()).toMatchObject({ document: graph, canUndo: false });
        session.redo();
        expect(session.getState().document).toEqual(document);
        session.dispose();
    });

    it.each([
        'read-only',
        'unregistered capability',
        'restricted insertion',
        'shared input',
        'multiple exits',
        'unused branch port',
        'edge rule',
        'edge extension',
    ] as const)('hides the action and rejects the command for %s', (scenario) => {
        const graph = branchGraph();
        const [
            ,
            sibling,
            between,
            after,
        ] = graph.connections;
        switch (scenario) {
            case 'shared input':
                sibling.target = 'department';
                sibling.targetPort = 'request';
                break;
            case 'multiple exits':
                graph.connections.push({ ...after, source: 'approval', sourcePort: 'out', id: 'another-exit' });
                break;
            case 'unused branch port':
                graph.nodes[2].ports.push({ ...graph.nodes[2].ports[1], id: 'fallback' });
                break;
            case 'edge rule':
                between.condition = { kind: 'example:when' };
                break;
            case 'edge extension':
                after.extensions = { 'example:on-leaving': true };
                break;
        }
        const designer = createDesigner({
            reorderable: scenario !== 'unregistered capability',
            picker: { when: (_, edgeId) => scenario !== 'restricted insertion' || edgeId !== 'line' },
        });
        const session = designer.createSession(graph, { canEdit: () => scenario !== 'read-only' });
        expect(session.actions('node-menu', { nodeId: 'department' }).map(({ name }) => name)).not.toContain(up);
        expect(session.execute(up, 'department')).toBe(false);
        expect(session.execute(down, 'approval')).toBe(false);
        expect(session.getState()).toMatchObject({ document: graph, canUndo: false });
        session.dispose();
    });
});
