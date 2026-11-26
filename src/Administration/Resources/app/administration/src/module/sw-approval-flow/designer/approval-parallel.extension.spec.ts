/** @sw-package framework */
import type { ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import { registerApprovalParallelNodes } from './approval-parallel.extension';
import ApprovalDesignerService from './approval-designer.service';

const input = { id: 'in', direction: 'input', channel: 'control', cardinality: 'one' } as const;
const output = { id: 'out', direction: 'output', channel: 'control', cardinality: 'one' } as const;

function graph(): ApprovalDesignGraph {
    return {
        schemaVersion: '1.0.0',
        id: 'transfer',
        meta: { name: 'Transfer', editingMode: 'oa', formSchemaRef: 'payment:transfer' },
        nodes: [
            {
                id: 'amount',
                type: 'payment:transfer-amount',
                typeVersion: '1.0.0',
                config: { currency: 'CNY', threshold: 10_000_000 },
                ports: [input, { ...output, id: 'atOrAbove' }],
                position: { x: 0, y: 0 },
                extensions: {},
            },
            {
                id: 'finance',
                type: 'core:approval',
                typeVersion: '1.0.0',
                config: { assignees: [{ kind: 'core:users', userIds: ['finance-manager'] }] },
                ports: [input, output],
                position: { x: 176, y: 152 },
                extensions: {},
            },
            {
                id: 'end',
                type: 'core:end',
                typeVersion: '1.0.0',
                config: { outcome: 'approved' },
                ports: [input],
                position: { x: 0, y: 304 },
                extensions: {},
            },
        ],
        connections: [
            {
                id: 'upper-branch',
                source: 'amount',
                sourcePort: 'atOrAbove',
                target: 'finance',
                targetPort: 'in',
                condition: { kind: 'always' },
                extensions: {},
            },
            {
                id: 'finance-end',
                source: 'finance',
                sourcePort: 'out',
                target: 'end',
                targetPort: 'in',
                condition: { kind: 'always' },
                extensions: {},
            },
        ],
        layout: { algorithm: 'core:layered', nodes: [] },
        extensions: {},
    };
}

describe('approval parallel nodes', () => {
    it('inserts a paired split and join on the high amount branch in one undoable edit', () => {
        const designer = new ApprovalDesignerService();
        designer.registerNode('core:approval@1.0.0', {
            settingsComponent: 'sw-approval-flow-node-settings',
            initialConfiguration: () => ({ assignees: [{ kind: 'core:users' }] }),
        });
        registerApprovalParallelNodes(designer);
        const original = graph();
        const presentation = designer.getNode('core:parallel-split@1.0.0');
        const session = designer.createSession(original, {});

        expect(presentation?.picker?.when?.(original, 'upper-branch')).toBe(true);
        expect(presentation?.picker?.when?.(original, 'finance-end')).toBe(false);
        expect(presentation?.picker?.when?.(original)).toBe(false);
        expect(designer.getNode('core:parallel-join@1.0.0')?.picker?.when?.(original, 'upper-branch')).toBe(false);

        const split = {
            id: 'split',
            type: 'core:parallel-split',
            typeVersion: '1.0.0',
            config: {},
            ports: [input, { ...output, id: 'left' }, { ...output, id: 'right' }],
            position: { x: 0, y: 0 },
            extensions: {},
        };
        expect(
            session.execute(presentation?.insertCommand ?? '', {
                connectionId: 'upper-branch',
                nextConnectionId: 'split-finance',
                node: split,
            }),
        ).toBe(true);

        const document = session.getState().document;
        const finance = document.nodes.find(({ id }) => id === 'finance');
        const risk = document.nodes.find(({ type, id }) => type === 'core:approval' && id !== 'finance');
        const join = document.nodes.find(({ type }) => type === 'core:parallel-join');

        expect(finance?.config).toEqual(original.nodes[1].config);
        expect(risk?.config.assignees).toEqual([{ kind: 'core:users' }]);
        expect(finance?.position.y).toBe(risk?.position.y);
        expect(join?.ports[0].cardinality).toBe('many');
        expect(document.nodes.find(({ id }) => id === split.id)?.config).toEqual({ joinNodeId: join?.id });
        expect(document.connections).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ source: 'amount', sourcePort: 'atOrAbove', target: split.id }),
                expect.objectContaining({ source: split.id, sourcePort: 'left', target: 'finance' }),
                expect.objectContaining({ source: split.id, sourcePort: 'right', target: risk?.id }),
                expect.objectContaining({ source: 'finance', target: join?.id }),
                expect.objectContaining({ source: risk?.id, target: join?.id }),
                expect.objectContaining({ source: join?.id, target: 'end' }),
            ]),
        );
        expect(document.connections).toHaveLength(6);

        expect(session.execute('core:undo')).toBe(true);
        expect(session.getState().document).toEqual(original);
        session.dispose();
    });
});
