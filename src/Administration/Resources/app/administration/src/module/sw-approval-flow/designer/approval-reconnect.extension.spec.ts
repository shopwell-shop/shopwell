/** @sw-package framework */
import type { ApprovalDesignGraph } from '../approval-flow-design.types';
import ApprovalDesignerService from './approval-designer.service';
import { RECONNECT, reconnectTargets, registerApprovalReconnect } from './approval-reconnect.extension';
import { registerApprovalParallelNodes } from './approval-parallel.extension';
import type { ApprovalDesignConnection, ApprovalDesignNode } from './approval-editor-session';

function node(id: string, type: string, row: number, inputs: string[], outputs: string[]): ApprovalDesignNode {
    return {
        id,
        type,
        typeVersion: '1.0.0',
        config: {},
        extensions: {},
        position: { x: 0, y: row * 152 },
        ports: [
            ...inputs.map((port) => ({
                id: port,
                direction: 'input' as const,
                channel: 'control' as const,
                cardinality: 'one' as const,
            })),
            ...outputs.map((port) => ({
                id: port,
                direction: 'output' as const,
                channel: 'control' as const,
                cardinality: 'one' as const,
            })),
        ],
    };
}

function connection(source: string, sourcePort: string, target: string, targetPort = 'in'): ApprovalDesignConnection {
    return {
        id: source + ':' + sourcePort,
        source,
        sourcePort,
        target,
        targetPort,
        condition: { kind: 'always' },
        extensions: {},
    };
}

function setup() {
    const designer = new ApprovalDesignerService();
    registerApprovalReconnect(designer);
    registerApprovalParallelNodes(designer);
    designer.registerNode('example:decision@1.0.0', {
        settingsComponent: '',
        initialConfiguration: () => ({}),
        exclusiveOutputs: true,
    });
    designer.registerNode('example:review@1.0.0', {
        settingsComponent: '',
        initialConfiguration: () => ({}),
        sharedBranchInputs: ['in'],
    });
    const decision = node('decision', 'example:decision', 1, ['in'], ['special', 'default']);
    decision.config = {
        branches: [{ id: 'special', label: 'Special', groups: [[{ field: 'days', operator: '>', value: 2 }]] }],
    };
    const specialist = node('specialist', 'example:review', 2, ['in'], ['out']);
    specialist.config = { reviewer: 'Specialist' };
    const finance = node('finance', 'example:review', 2, ['in'], ['out']);
    const end = node('end', 'core:end', 3, ['in'], []);
    end.ports[0].cardinality = 'many';
    const selected = connection('specialist', 'out', 'end');
    selected.extensions = { 'example:note': 'keep me' };
    const graph: ApprovalDesignGraph = {
        id: 'leave',
        schemaVersion: '1.0.0',
        meta: { name: 'Leave', formSchemaRef: 'leave', editingMode: 'oa' },
        nodes: [
            decision,
            specialist,
            finance,
            end,
        ],
        connections: [
            connection('decision', 'special', 'specialist'),
            connection('decision', 'default', 'finance'),
            selected,
            connection('finance', 'out', 'end'),
        ],
        layout: { algorithm: 'core:layered', nodes: [] },
        extensions: {},
    };
    const edit = { connectionId: selected.id, target: finance.id, targetPort: 'in' };
    return { designer, graph, edit, selected, decision, specialist, finance };
}

describe('changing the next step of an approval connection', () => {
    it('offers the connection action only for an editable edge with an alternative', () => {
        const { designer, graph, selected } = setup();
        const session = designer.createSession(graph, {});
        const target = { connectionId: selected.id };
        const action = 'approval:change-destination';

        expect(session.actions('edge-menu', target).map(({ name }) => name)).toContain(action);
        expect(session.runAction(action, target)).toBe(true);
        expect(session.activeDialog).toMatchObject({
            component: { component: 'sw-approval-flow-destination-modal' },
            props: target,
        });
        session.context.ui.closeDialog();
        expect(session.getState().canUndo).toBe(false);

        expect(session.getState().document).toEqual(graph);

        // A serial edge has nowhere else to go when the downstream inputs are occupied.
        const serial = { ...graph, nodes: [graph.nodes[1], graph.nodes[3]], connections: [selected] };
        const single = designer.createSession(serial, {});
        const viewer = designer.createSession(graph, { canEdit: () => false });
        for (const unavailable of [single, viewer]) {
            expect(unavailable.actions('edge-menu', target).map(({ name }) => name)).not.toContain(action);
            expect(unavailable.runAction(action, target)).toBe(false);
            expect(unavailable.execute(action, selected.id)).toBe(false);
            expect(unavailable.activeDialog).toBeNull();
        }
    });

    it('widens an exclusive sibling input and restores the exact draft in one undo', () => {
        const { designer, graph, selected, edit, finance } = setup();
        const session = designer.createSession(graph, {});
        expect(reconnectTargets(graph, selected, designer)).toEqual([{ target: finance.id, targetPort: 'in' }]);
        expect(session.execute(RECONNECT, edit)).toBe(true);
        const changed = session.getState().document;
        expect(changed.connections).toEqual(
            graph.connections.map((edge) => (edge.id === selected.id ? { ...edge, target: finance.id } : edge)),
        );
        expect(changed.nodes.map(({ config, id }) => ({ config, id }))).toEqual(
            graph.nodes.map(({ config, id }) => ({ config, id })),
        );
        expect(changed.nodes.find(({ id }) => id === finance.id)?.ports[0].cardinality).toBe('many');
        expect(changed.nodes.map(({ position }) => position.y)).toEqual([
            152,
            304,
            456,
            608,
        ]);
        expect(session.execute(RECONNECT, edit)).toBe(false);
        session.undo();
        expect(session.getState().document).toEqual(graph);
        session.redo();
        expect(session.getState().document).toEqual(changed);
    });

    it('applies the same target rules to the picker and to direct commands', () => {
        const { graph, selected, designer, edit, decision, finance } = setup();
        const plugin = node('custom', 'example:step', 1, ['first', 'second'], ['out']);
        graph.nodes.push(plugin);
        graph.meta.editingMode = 'free';
        graph.connections.push(connection('custom', 'out', decision.id), connection('external', 'out', plugin.id, 'first'));
        const session = designer.createSession(graph, {});
        for (const target of [
            decision.id,
            selected.source,
            selected.target,
            plugin.id,
        ]) {
            expect(session.execute(RECONNECT, { ...edit, target, targetPort: target === plugin.id ? 'first' : 'in' })).toBe(
                false,
            );
        }
        finance.type = 'example:private-input';
        expect(reconnectTargets(graph, selected, designer)).not.toContainEqual({ target: finance.id, targetPort: 'in' });
        decision.type = 'example:unknown';
        finance.type = 'example:review';
        expect(reconnectTargets(graph, selected, designer)).not.toContainEqual({ target: finance.id, targetPort: 'in' });
        expect(session.getState().canUndo).toBe(false);
        expect(designer.createSession(graph, { canEdit: () => false }).execute(RECONNECT, edit)).toBe(false);
        // A detached plugin input with a path back to the source is still a cycle.
        expect(session.execute(RECONNECT, { ...edit, target: plugin.id, targetPort: 'second' })).toBe(false);
        graph.connections = graph.connections.filter((edge) => edge.source !== plugin.id);
        const free = designer.createSession(graph, {});
        expect(free.execute(RECONNECT, { ...edit, target: plugin.id, targetPort: 'second' })).toBe(true);
        expect(free.getState().document.nodes).toEqual(graph.nodes);
    });

    it('blocks escape from a parallel lane and entry from the opposite lane or its split', () => {
        const { designer, graph, finance, selected } = setup();
        const split = node('split', 'core:parallel-split', 2, ['in'], ['left', 'right']);
        const join = node('join', 'core:parallel-join', 4, ['in'], ['out']);
        split.config = { joinNodeId: join.id };
        join.ports[0].cardinality = 'many';
        graph.nodes.push(split, join);
        graph.connections = [
            connection('decision', 'special', split.id),
            connection(split.id, 'left', 'specialist'),
            connection(split.id, 'right', finance.id),
            { ...selected, target: join.id },
            connection(finance.id, 'out', join.id),
            connection(join.id, 'out', 'end'),
        ];
        const session = designer.createSession(graph, {});
        for (const [connectionId, target] of [
            [selected.id, 'end'],
            [selected.id, finance.id],
            ['split:left', finance.id],
            ['decision:special', join.id],
        ]) {
            expect(session.execute(RECONNECT, { connectionId, target, targetPort: 'in' })).toBe(false);
        }
        expect(session.getState().document).toEqual(graph);
    });
});
