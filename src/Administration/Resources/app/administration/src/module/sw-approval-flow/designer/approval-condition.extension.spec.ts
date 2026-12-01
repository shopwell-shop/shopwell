/** @sw-package framework */
import ApprovalDesignerService from './approval-designer.service';
import { registerConditionNode } from './approval-condition.extension';
import type { ApprovalNodeDescriptor } from '../approval-flow-design.types';

describe('conditional branch presentation', () => {
    /**
     * @regression
     * @see https://github.com/shopwell-shop/shopwell/blob/ce836af32cda828c747bfa4e7914c105993fec35/src/Administration/Resources/app/administration/src/module/sw-approval-flow/designer/approval-condition.extension.ts#L85
     * @seeException The audit reproduced this against the linked revision before the fix.
     */
    it('keeps the last minor unit of a large currency threshold visible in the branch summary', () => {
        const designer = new ApprovalDesignerService();
        registerConditionNode(designer);
        const view = designer.getNode('core:condition@1.0.0')?.view?.(
            {
                id: 'condition',
                type: 'core:condition',
                typeVersion: '1.0.0',
                config: {
                    branches: [
                        {
                            id: 'large',
                            label: 'Large payment',
                            groups: [[{ field: 'amount', operator: '>=', value: Number.MAX_SAFE_INTEGER, currency: 'CNY' }]],
                        },
                    ],
                },
                ports: [],
                position: { x: 0, y: 0 },
                extensions: {},
            },
            (key) => key,
        );

        expect(view?.outputDescriptions?.large).toBe('amount ≥ 90,071,992,547,409.91 CNY');
    });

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
        node.config = {
            branches: [
                { id: branchId, label: 'Travel', groups: [[{ field: 'travel', operator: 'selected', value: 'abroad' }]] },
            ],
        };
        const formSchema = JSON.stringify({
            properties: { travel: { type: 'string', title: 'Trip', oneOf: [{ const: 'abroad', title: 'International' }] } },
        });
        const choice = designer.getNode(descriptor.key)?.view?.(node, (key) => key, { ...business, formSchema });
        expect(choice?.outputDescriptions?.[branchId]).toBe('Trip sw-approval-flow.condition.selected International');
        expect(choice?.configurationIssues).toEqual([]);
        node.config = {
            branches: [
                {
                    id: branchId,
                    label: 'Travel',
                    groups: [[{ field: 'travel', operator: 'containsAll', value: ['rail', 'air'] }]],
                },
            ],
        };
        const multiChoice = {
            type: 'array',
            title: 'Transport',
            items: {
                type: 'string',
                oneOf: [
                    { const: 'rail', title: 'Train' },
                    { const: 'air', title: 'Plane' },
                ],
            },
        };
        const multiple = designer.getNode(descriptor.key)?.view?.(node, (key) => key, {
            ...business,
            formSchema: JSON.stringify({ properties: { travel: multiChoice } }),
        });
        expect(multiple?.outputDescriptions?.[branchId]).toContain('Train');
        expect(multiple?.outputDescriptions?.[branchId]).toContain('Plane');
        expect(multiple?.configurationIssues).toEqual([]);
        multiChoice.items.oneOf.pop();
        const removed = designer.getNode(descriptor.key)?.view?.(node, (key) => key, {
            ...business,
            formSchema: JSON.stringify({ properties: { travel: multiChoice } }),
        });
        expect(removed?.configurationIssues?.[0].message).toContain('optionUnavailable');
        node.config = {
            branches: [
                { id: branchId, label: 'Ordinary review', groups: [[{ field: 'seal', operator: '=', value: false }]] },
            ],
        };
        const booleanView = designer.getNode(descriptor.key)?.view?.(node, (key) => key, {
            ...business,
            formSchema: '{"properties":{"seal":{"type":"boolean","title":"Seal"}}}',
        });
        expect(booleanView?.outputDescriptions?.[branchId]).toBe('Seal = global.default.no');
        expect(booleanView?.configurationIssues).toEqual([]);
        designer.conditionOperators.register('calendar:weekday', {
            supports: (field) => field.format === 'date',
            label: () => 'Is a weekday',
            requiresValue: false,
        });
        node.config = {
            branches: [{ id: branchId, label: 'Weekdays', groups: [[{ field: 'day', operator: 'calendar:weekday' }]] }],
        };
        const extensionView = designer.getNode(descriptor.key)?.view?.(node, (key) => key, {
            ...business,
            formSchema: '{"properties":{"day":{"type":"string","format":"date","title":"Departure"}}}',
        });
        expect(extensionView?.outputDescriptions?.[branchId]).toBe('Departure Is a weekday');
        expect(extensionView?.configurationIssues).toEqual([]);
        expect(view?.outputLabels?.fallback).toBe('sw-approval-flow.condition.fallback');
    });
});
