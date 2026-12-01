/** @sw-package framework */
/** @private */
export interface ApprovalNodeDescriptor {
    key: string;
    type: string;
    version: string;
    labelSnippet: string;
    configurationSchema: string;
    configurationSchemaId: string;
    configurationSchemaHash: string;
    draftConfigurationSchema: string;
    ports: Record<string, 'input' | 'output'>;
    outputPortsFrom?: string;
    allowedEffects: ('advance' | 'requestApproval' | 'complete' | 'openScope' | 'callSubflow' | 'wait')[];
}

/** @private */
export interface ApprovalBusinessDescriptor {
    key: string;
    type: string;
    version: string;
    labelSnippet: string;
    formSchema: string;
    formSchemaId: string;
    formSchemaHash: string;
    label?: string;
}

/** @private */
export interface ApprovalPolicyDescriptor {
    ordered: boolean;
    maxAssignees?: number;
    key: string;
    type: string;
    version: string;
    labelSnippet: string;
}

/** @private */
export interface ApprovalDesignCatalog {
    approvalPolicies: ApprovalPolicyDescriptor[];
    timeoutPolicies: { type: string; labelSnippet: string }[];
    graphSchema: string;
    nodeTypes: ApprovalNodeDescriptor[];
    businessTypes: ApprovalBusinessDescriptor[];
}

/** @private */
export type ApprovalJsonValue =
    | string
    | number
    | boolean
    | null
    | ApprovalJsonValue[]
    | { [key: string]: ApprovalJsonValue };

/** @public */
export interface ApprovalDesignGraph {
    schemaVersion: string;
    id: string;
    meta: { name: string; editingMode: string; formSchemaRef: string };
    nodes: {
        id: string;
        name?: string;
        type: string;
        typeVersion: string;
        config: Record<string, ApprovalJsonValue>;
        ports: { id: string; direction: 'input' | 'output'; channel: 'control'; cardinality: 'one' | 'many' }[];
        position: { x: number; y: number };
        extensions: Record<string, ApprovalJsonValue>;
    }[];
    connections: {
        id: string;
        source: string;
        target: string;
        sourcePort: string;
        targetPort: string;
        condition: { kind: string; [key: string]: ApprovalJsonValue };
        extensions: Record<string, ApprovalJsonValue>;
    }[];
    layout: { algorithm: string; nodes: { nodeId: string; width: number; height: number; collapsed: boolean }[] };
    extensions: Record<string, ApprovalJsonValue>;
}

/** The published diagram and the editable document share the same canvas geometry. @private */
export interface ApprovalCanvasGraph {
    meta: Pick<ApprovalDesignGraph['meta'], 'editingMode'>;
    nodes: Pick<ApprovalDesignGraph['nodes'][number], 'id' | 'type' | 'typeVersion' | 'position' | 'ports'>[];
    connections: Pick<
        ApprovalDesignGraph['connections'][number],
        'id' | 'source' | 'sourcePort' | 'target' | 'targetPort'
    >[];
}

/** @private */
export interface ApprovalGraphDiagnostic {
    category: 'structure' | 'draft' | 'capability';
    code: string;
    path: string;
    message: string;
}

/** @private */
export interface ApprovalDesignDraft extends Pick<Entity<'approval_flow_draft'>, 'definitionId' | 'revision' | 'graphJson'> {
    diagnostics: ApprovalGraphDiagnostic[];
}

/** @private */
export interface ApprovalReleaseActivation {
    businessType: string;
    businessVersion: string;
    expectedRevision: number;
    expectedVersion: number;
}
