/** @sw-package framework */
import type { ApprovalDesignGraph, ApprovalNodeDescriptor } from '../service/approval-flow-design.api.service';
import {
    ADD_CONDITION_BRANCH,
    APPLY_CONDITION_BRANCH,
    commonBranchContinuation,
    conditionBranchTargets,
} from './approval-condition-branch';
import { registerConditionNode } from './approval-condition.extension';
import { createApprovalDesignGraph } from './approval-design-graph';
import ApprovalDesignerService from './approval-designer.service';
import { registerApprovalParallelNodes } from './approval-parallel.extension';

function descriptor(type: string, ports: ApprovalNodeDescriptor['ports']): ApprovalNodeDescriptor {
    return {
        key: type + '@1.0.0',
        type,
        version: '1.0.0',
        labelSnippet: type,
        ports,
        allowedEffects: [],
        configurationSchema: '{}',
        draftConfigurationSchema: '{}',
        configurationSchemaHash: '',
        configurationSchemaId: type,
    };
}

function setup() {
    const designer = new ApprovalDesignerService();
    registerConditionNode(designer);
    registerApprovalParallelNodes(designer);
    const approval = descriptor('core:approval', { in: 'input', out: 'output' });
    const condition = { ...descriptor('core:condition', { in: 'input', fallback: 'output' }), outputPortsFrom: 'branches' };
    const catalog = {
        graphSchema: '{}',
        businessTypes: [],
        nodeTypes: [
            descriptor('core:start', { out: 'output' }),
            approval,
            descriptor('core:end', { in: 'input' }),
            condition,
        ],
    };
    const graph = createApprovalDesignGraph(catalog, designer);
    const [start, review, end] = graph.nodes;
    const session = designer.createSession(graph, {}, catalog.nodeTypes);
    const gate = designer.createNode(condition, { x: 0, y: 0 });
    session.execute('approval:insert-condition', {
        connectionId: graph.connections[0].id,
        node: gate,
        nextConnectionId: 'default',
    });
    return { designer, session, gate, approval, condition, start, review, end };
}

describe('adding a route to a conditional approval', () => {
    it('inserts and connects a separate reviewer in a single undoable edit', () => {
        const { designer, session, gate, approval, end } = setup();
        const before = session.getState().document;
        expect(session.runAction(ADD_CONDITION_BRANCH, { nodeId: gate.id })).toBe(true);
        const props = session.activeDialog!.props;
        session.context.ui.closeDialog();
        expect(session.getState().document).toEqual(before);
        const destination = commonBranchContinuation(before, gate.id);
        expect(destination).toEqual({ target: end.id, targetPort: 'in' });
        const review = designer.createNode(approval, { x: 0, y: 0 });
        const edit = { ...props, label: 'Foreign currency', destination, review };
        expect(session.execute(APPLY_CONDITION_BRANCH, edit)).toBe(true);
        const changed = session.getState().document;
        expect(changed.connections).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ source: gate.id, sourcePort: props.branchId, target: review.id }),
                expect.objectContaining({ source: review.id, target: end.id }),
            ]),
        );
        const positions = changed.nodes.filter(({ type }) => type === 'core:approval').map(({ position }) => position);
        expect(new Set(positions.map(({ x }) => x)).size).toBe(3);
        expect(new Set(positions.map(({ y }) => y)).size).toBe(1);
        expect(session.execute(APPLY_CONDITION_BRANCH, edit)).toBe(false);
        session.undo();
        expect(session.getState().document).toEqual(before);
        session.redo();
        expect(session.getState().document).toEqual(changed);
    });

    it('can add a second review on only the matching route before a shared end', () => {
        const { designer, session, condition, approval, review, end } = setup();
        const before = session.getState().document;
        const exit = before.connections.find((edge) => edge.source === review.id)!;
        const inner = designer.createNode(condition, review.position);
        session.execute('approval:insert-condition', { connectionId: exit.id, node: inner, nextConnectionId: 'direct' });
        const nested = session.getState().document;
        const routes = nested.connections.filter((edge) => edge.source === inner.id);
        expect(routes.map((edge) => edge.sourcePort).sort()).toEqual(
            inner.ports
                .filter((p) => p.direction === 'output')
                .map((p) => p.id)
                .sort(),
        );
        expect(routes.every((edge) => edge.target === end.id && edge.targetPort === 'in')).toBe(true);
        const matching = routes.find((edge) => edge.sourcePort !== 'fallback')!;
        const extra = designer.createNode(approval, review.position);
        session.execute('approval:insert-node', {
            connectionId: matching.id,
            node: extra,
            nextConnectionId: 'after-review',
        });
        const reopened = designer.createSession(
            JSON.parse(JSON.stringify(session.getState().document)) as ApprovalDesignGraph,
            {},
        );
        expect(reopened.getState().document.connections).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ source: inner.id, sourcePort: 'fallback', target: end.id }),
                expect.objectContaining({ id: matching.id, source: inner.id, target: extra.id }),
                expect.objectContaining({ source: extra.id, target: end.id }),
            ]),
        );
        session.undo();
        expect(session.getState().document).toEqual(nested);
        session.undo();
        expect(session.getState().document).toEqual(before);
    });

    it('links to an existing reviewer and restores its original input on undo', () => {
        const { session, gate, review, start } = setup();
        const before = session.getState().document;
        const edit = {
            conditionId: gate.id,
            branchId: 'express',
            label: 'Express',
            destination: { target: review.id, targetPort: 'in' },
        };
        expect(
            session.execute(APPLY_CONDITION_BRANCH, { ...edit, destination: { target: start.id, targetPort: 'out' } }),
        ).toBe(false);
        expect(session.execute(APPLY_CONDITION_BRANCH, edit)).toBe(true);
        const changed = session.getState().document;
        expect(changed.nodes).toHaveLength(before.nodes.length);
        expect(changed.nodes.find(({ id }) => id === review.id)?.ports[0].cardinality).toBe('many');
        expect(changed.connections.at(-1)).toMatchObject({ source: gate.id, sourcePort: edit.branchId, target: review.id });
        session.undo();
        expect(session.getState().document).toEqual(before);
    });

    it('respects occupied plugin inputs, incomplete routes and read-only sessions', () => {
        const { designer, session, gate, review, end } = setup();
        const graph = session.getState().document;
        graph.nodes.find(({ id }) => id === review.id)!.type = 'plugin:review';
        graph.connections = graph.connections.filter((edge) => edge.source !== gate.id || edge.sourcePort === 'fallback');
        expect(commonBranchContinuation(graph, gate.id)).toBeUndefined();
        const targets = conditionBranchTargets(graph, gate.id, 'new').map(({ target }) => target);
        expect(targets).not.toContain(review.id);
        expect(targets).not.toContain(gate.id);
        expect(targets).toContain(end.id);
        const readOnly = designer.createSession(graph, { canEdit: () => false });
        expect(readOnly.runAction(ADD_CONDITION_BRANCH, { nodeId: gate.id })).toBe(false);
    });

    it('offers the parallel join to a condition within the lane and excludes the opposite lane and downstream end', () => {
        const { designer, session, gate, review, end } = setup();
        const split = designer.createNode(
            descriptor('core:parallel-split', { in: 'input', left: 'output', right: 'output' }),
            { x: 0, y: 0 },
        );
        expect(
            session.execute('approval:insert-parallel', {
                connectionId: 'default',
                node: split,
                nextConnectionId: 'left-review',
            }),
        ).toBe(true);
        const inner = designer.createNode(
            { ...descriptor('core:condition', { in: 'input', fallback: 'output' }), outputPortsFrom: 'branches' },
            { x: 0, y: 0 },
        );
        expect(
            session.execute('approval:insert-condition', {
                connectionId: 'left-review',
                node: inner,
                nextConnectionId: 'inner-default',
            }),
        ).toBe(true);
        const graph = session.getState().document;
        const joinId = graph.nodes.find(({ id }) => id === split.id)!.config.joinNodeId;
        const other = graph.connections.find((edge) => edge.source === split.id && edge.sourcePort === 'right')!;
        const targets = conditionBranchTargets(graph, inner.id, 'extra').map(({ target }) => target);
        expect(targets).toContain(review.id);
        expect(targets).toContain(joinId);
        expect(targets).not.toContain(other.target);
        expect(targets).not.toContain(end.id);
        expect(conditionBranchTargets(graph, gate.id, 'extra').map(({ target }) => target)).not.toContain(joinId);
    });

    it('can start a route in an unfinished draft with no downstream nodes', () => {
        const { designer, session, gate, approval } = setup();
        const graph = session.getState().document;
        graph.nodes = [graph.nodes.find(({ id }) => id === gate.id)!];
        graph.connections = [];
        const draft = designer.createSession(graph, {});
        const review = designer.createNode(approval, { x: 0, y: 0 });
        expect(draft.execute(APPLY_CONDITION_BRANCH, { conditionId: gate.id, branchId: 'new', label: 'New', review })).toBe(
            true,
        );
        expect(draft.getState().document.connections).toEqual([
            expect.objectContaining({ source: gate.id, target: review.id }),
        ]);
    });
});
