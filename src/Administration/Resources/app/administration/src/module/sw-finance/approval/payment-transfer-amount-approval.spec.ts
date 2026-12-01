/** @sw-package framework */
import ApprovalDesignerService from 'src/module/sw-approval-flow/designer/approval-designer.service';
import { registerApprovalNode } from 'src/module/sw-approval-flow/designer/approval-node.extension';
import type { ApprovalNodeInsertion } from 'src/module/sw-approval-flow/designer/approval-designer.service';
import type { ApprovalDesignGraph } from 'src/module/sw-approval-flow/service/approval-flow-design.api.service';
import { registerPaymentTransferAmountApproval } from './payment-transfer-amount-approval';

const input = { id: 'in', direction: 'input', channel: 'control', cardinality: 'one' } as const;
const output = { id: 'out', direction: 'output', channel: 'control', cardinality: 'one' } as const;

function graph(): ApprovalDesignGraph {
    return {
        schemaVersion: '1.0.0',
        id: 'transfer',
        meta: { name: 'Transfer', editingMode: 'oa', formSchemaRef: 'payment:transfer' },
        nodes: [
            {
                id: 'start',
                type: 'core:start',
                typeVersion: '1.0.0',
                config: { businessType: 'payment:transfer' },
                ports: [output],
                position: { x: 0, y: 0 },
                extensions: {},
            },
            {
                id: 'review',
                type: 'core:approval',
                typeVersion: '1.0.0',
                config: {
                    assignees: [{ kind: 'core:users', userIds: ['finance'] }],
                    policy: { kind: 'core:sequential', reject: 'veto' },
                    fields: [{ field: 'form.amount', access: 'readOnly', required: false }],
                    emptyAssignees: 'incident',
                },
                ports: [input, output],
                position: { x: 0, y: 152 },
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
                id: 'start-review',
                source: 'start',
                sourcePort: 'out',
                target: 'review',
                targetPort: 'in',
                condition: { kind: 'always' },
                extensions: {},
            },
            {
                id: 'review-end',
                source: 'review',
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

describe('payment transfer amount approval editor', () => {
    it('adds one exclusive split, retains the existing reviewer and undoes the entire edit', () => {
        const designer = new ApprovalDesignerService();
        registerApprovalNode(designer);
        designer.registerNode('core:end@1.0.0', {
            settingsComponent: '',
            initialConfiguration: () => ({}),
            sharedBranchInputs: ['in'],
        });
        registerPaymentTransferAmountApproval(designer);
        const presentation = designer.getNode('payment:transfer-amount@1.0.0');
        const original = graph();
        const session = designer.createSession(original, {});
        const payload: ApprovalNodeInsertion = {
            connectionId: 'start-review',
            nextConnectionId: 'amount-review',
            node: {
                id: 'amount',
                type: 'payment:transfer-amount',
                typeVersion: '1.0.0',
                config: { currency: 'CNY' },
                ports: [input, { ...output, id: 'below' }, { ...output, id: 'atOrAbove' }],
                position: { x: 0, y: 0 },
                extensions: {},
            },
        };

        expect(presentation?.picker?.when?.(original, 'start-review')).toBe(true);
        expect(presentation?.picker?.when?.(original, 'review-end')).toBe(false);
        expect(session.execute(presentation?.insertCommand ?? '', payload)).toBe(true);

        const document = session.getState().document;
        const manager = document.nodes[4];
        const views = designer.nodeViews(
            document,
            { nodeTypes: [], businessTypes: [], approvalPolicies: [], timeoutPolicies: [], graphSchema: '' },
            {},
            (key) => key,
        );
        expect(views.amount).toMatchObject({
            outputOrder: ['below', 'atOrAbove'],
            outputLabels: {
                below: 'sw-finance.transfer.approvalAmount.below',
                atOrAbove: 'sw-finance.transfer.approvalAmount.atOrAbove',
            },
        });
        expect(document.nodes[1].config).toEqual(original.nodes[1].config);
        expect(manager.config).toEqual({ ...original.nodes[1].config, assignees: [{ kind: 'core:users' }] });
        expect(document.connections).toEqual([
            expect.objectContaining({ source: 'start', target: 'amount' }),
            expect.objectContaining({ source: 'review', target: 'end' }),
            expect.objectContaining({ source: 'amount', sourcePort: 'below', target: 'review' }),
            expect.objectContaining({ source: 'amount', sourcePort: 'atOrAbove', target: manager.id }),
            expect.objectContaining({ source: manager.id, target: 'end' }),
        ]);
        expect(document.nodes[2].ports[0].cardinality).toBe('many');
        expect(session.execute('core:undo')).toBe(true);
        expect(session.getState().document).toEqual(original);
        session.dispose();
    });
});
