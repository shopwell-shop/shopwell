/** @sw-package framework */
import type {
    ApprovalBusinessDescriptor,
    ApprovalDesignCatalog,
    ApprovalDesignGraph,
} from '../service/approval-flow-design.api.service';
import type ApprovalDesignerService from './approval-designer.service';
import { APPROVAL_NODE_STEP } from './approval-editing.extension';

/** @private */
export function approvalEntryLabel(
    business: ApprovalBusinessDescriptor,
    translate: (key: string) => string | undefined,
): string {
    const name = business.label ?? translate(business.labelSnippet) ?? business.type;
    return `${name} · ${business.version}`;
}

/** @private */
export function createApprovalDesignGraph(
    catalog: ApprovalDesignCatalog,
    designer: ApprovalDesignerService,
): ApprovalDesignGraph {
    const business = catalog.businessTypes[0];
    const startType = catalog.nodeTypes.find((type) => type.key === 'core:start@1.0.0');
    const endType = catalog.nodeTypes.find((type) => type.key === 'core:end@1.0.0');
    const approvalType = catalog.nodeTypes.find((type) => type.key === 'core:approval@1.0.0');
    if (!startType || !endType || !approvalType) {
        throw new Error('The approval design catalog is missing a built-in node type.');
    }

    const start = designer.createNode(startType, { x: 0, y: 0 });
    start.config = business ? { businessType: business.type } : {};
    const approval = designer.createNode(approvalType, { x: 0, y: APPROVAL_NODE_STEP });
    const end = designer.createNode(endType, { x: 0, y: APPROVAL_NODE_STEP * 2 });
    const nodes = [start, approval, end];

    return {
        id: Shopwell.Utils.createId(),
        schemaVersion: '1.0.0',
        meta: { name: '', editingMode: 'oa', formSchemaRef: business?.formSchemaId ?? '' },
        nodes,
        connections: nodes.slice(1).map((target, index) => ({
            id: Shopwell.Utils.createId(),
            source: nodes[index].id,
            sourcePort: 'out',
            target: target.id,
            targetPort: 'in',
            condition: { kind: 'always' },
            extensions: {},
        })),
        layout: { algorithm: 'core:layered', nodes: [] },
        extensions: {},
    };
}
