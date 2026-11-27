/** @sw-package framework */
import ApprovalDesignerService from './approval-designer.service';
import { registerConditionNode } from './approval-condition.extension';
import type { ApprovalNodeDescriptor } from '../service/approval-flow-design.api.service';

describe('conditional branch presentation', () => {
    it('describes the selected stable output using the business field and currency precision', () => {
        const designer = new ApprovalDesignerService();
        registerConditionNode(designer);
        const descriptor: ApprovalNodeDescriptor = {
            key: 'core:condition@1.0.0',
            type: 'core:condition',
            version: '1.0.0',
            labelSnippet: 'condition',
            ports: { in: 'input', fallback: 'output' },
            outputPortsFrom: 'branches',
            allowedEffects: ['advance'],
            configurationSchema: '{}',
            configurationSchemaId: 'condition',
            configurationSchemaHash: '',
            draftConfigurationSchema: '{}',
        };
        const node = designer.createNode(descriptor, { x: 0, y: 0 });
        const branchId = node.ports[2].id;
        node.config = {
            branches: [
                {
                    id: branchId,
                    label: 'Capital expenditure',
                    groups: [[{ field: 'budget', operator: '>=', value: 100005, currencyField: 'unit', currency: 'CNY' }]],
                },
            ],
        };
        const business = {
            type: 'purchase:order',
            version: '1.0.0',
            key: 'purchase:order@1.0.0',
            labelSnippet: 'purchase',
            formSchemaId: 'purchase',
            formSchemaHash: '',
            formSchema: JSON.stringify({
                properties: {
                    budget: {
                        title: 'Budget',
                        type: 'integer',
                        'x-shopwell-condition': { operators: ['>='], currencyField: 'unit' },
                    },
                    unit: { type: 'string' },
                },
            }),
        };
        const view = designer.getNode(descriptor.key)?.view?.(node, (key) => key, business);
        expect(view?.outputLabels?.[branchId]).toBe('Capital expenditure');
        expect(view?.outputDescriptions?.[branchId]).toBe('Budget ≥ 1,000.05 CNY');
        expect(view?.explainOutput?.(branchId, '/branches/0/groups/0', { budget: 250000, unit: 'CNY' })).toEqual({
            summary: 'sw-approval-flow.preview.matchedPriority',
            comparisons: [{ condition: 'Budget ≥ 1,000.05 CNY', actual: '2,500 CNY' }],
        });
        expect(view?.explainOutput?.('fallback', '/branches', { budget: 35, unit: 'EUR' })).toEqual({
            summary: 'sw-approval-flow.preview.noMatch',
            comparisons: [],
        });
        expect(
            view?.explainOutput?.('fallback', '/branches', { budget: 35, unit: 'EUR' }, ['/branches/0/groups/0/0/currency'])
                ?.comparisons,
        ).toEqual([
            {
                heading: '1. Capital expenditure',
                configurationPath: '/branches/0/groups/0/0/currency',
                condition: 'unit = CNY',
                actual: 'EUR',
            },
        ]);
        expect(
            view?.explainOutput?.('fallback', '/branches', { budget: 35, unit: 'CNY' }, ['/branches/0/groups/0/0/value'])
                ?.comparisons,
        ).toEqual([
            {
                heading: '1. Capital expenditure',
                configurationPath: '/branches/0/groups/0/0/value',
                condition: 'Budget ≥ 1,000.05 CNY',
                actual: '0.35 CNY',
            },
        ]);
        expect(view?.configurationIssues).toEqual([]);
        const changed = designer.getNode(descriptor.key)?.view?.(node, (key) => key, {
            ...business,
            formSchema: '{"properties":{}}',
        });
        expect(changed?.configurationIssues).toEqual([
            {
                path: '/branches/0/groups/0/0',
                message: 'Capital expenditure · budget · sw-approval-flow.condition.fieldUnavailable',
            },
        ]);
        expect(view?.outputLabels?.fallback).toBe('sw-approval-flow.condition.fallback');
    });
});
