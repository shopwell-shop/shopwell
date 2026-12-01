/** @sw-package framework */
import { createConditionRegistry } from './approval-condition-registry';
import { CanvasEditorSession } from 'src/core/canvas-editor/canvas-editor-session';
import type { CanvasExtensionContext, CanvasSessionOptions } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalAssigneeNames } from './approval-assignee-sources';
import type { ApprovalDesignNode } from './approval-editor-session';
import { configuredNodePorts } from './approval-node-ports';
import { APPROVAL_EDITING, createApprovalEditing } from './approval-editing.extension';
import type {
    ApprovalBusinessDescriptor,
    ApprovalDesignCatalog,
    ApprovalDesignGraph,
    ApprovalJsonValue,
    ApprovalNodeDescriptor,
} from '../approval-flow-design.types';

/** @public */
export interface ApprovalNodeView {
    title: string;
    icon?: string;
    summary?: string;
    /** Outputs shown as editable branch cards in evaluation order. */
    outputOrder?: string[];
    outputLabels?: Record<string, string>;
    /** Diagnostics relative to the node configuration, evaluated against the current editor document. */
    configurationIssues?: { path: string; message: string }[];
    outputDescriptions?: Record<string, string>;
    shape?: 'step' | 'terminal';
    tone?: 'brand' | 'attention' | 'neutral';
}

/** Payload for a node's connection insertion command. @public */
export interface ApprovalNodeInsertion {
    connectionId: string;
    node: ApprovalDesignGraph['nodes'][number];
    nextConnectionId: string;
}

/**
 * Administration extensions register presentation for an exact server-declared node version.
 *
 * @public
 */
export interface ApprovalNodePresentation {
    settingsComponent: string;
    shape?: ApprovalNodeView['shape'];
    /** Meteor icon used on the canvas and by default in the node picker. */
    icon?: string;
    /** Localized names of fixed output ports, shared by the editor and participant diagrams. */
    outputLabelSnippets?: Record<string, string>;
    directoryIds?: (node: ApprovalDesignGraph['nodes'][number], entity: 'user' | 'acl_role') => string[];
    initialConfiguration: () => Record<string, ApprovalJsonValue>;
    view?: (
        node: ApprovalDesignGraph['nodes'][number],
        translate: (key: string, count?: number) => string,
        business?: ApprovalBusinessDescriptor,
        assigneeNames?: ApprovalAssigneeNames,
    ) => Partial<ApprovalNodeView>;
    /** Localized labels and optional display values for configuration keys in a publication review. */
    reviewFields?: (
        node: ApprovalDesignGraph['nodes'][number],
        view: ApprovalNodeView,
        translate: (key: string) => string,
    ) => Record<string, { label: string; value?: string }>;
    picker?: {
        icon?: string;
        groupSnippet?: string;
        when?: (document: ApprovalDesignGraph, connectionId?: string) => boolean;
    };
    /** Register this command with the session to insert the node on a connection. */
    insertCommand?: string;
    /** Allow a serial copy of this single-input, single-output step with its existing configuration. */
    duplicable?: boolean;
    /** Initialize a sibling from an independent copy of this serial step's settings, keyed by branch kind. */
    branchConfiguration?: Partial<Record<string, (config: ApprovalDesignNode['config']) => ApprovalDesignNode['config']>>;
    /** Allow this step to swap execution order with an adjacent serial step. */
    reorderable?: boolean;
    /** Set to false when the node provides its own removal action. */
    removable?: boolean;
    portCardinality?: Record<string, 'one' | 'many'>;
    /** Exactly one output can be taken on each visit to this node. */
    exclusiveOutputs?: boolean;
    /** Inputs the designer may widen when mutually exclusive branches share a destination. */
    sharedBranchInputs?: readonly string[];
    /** Enclose branches in their respective lanes until the declared join. */
    branchScope?: (
        graph: ApprovalDesignGraph,
        nodeId: string,
    ) => { joinId: string; lanes: ReadonlySet<string>[] } | undefined;
}

/** An approval source with empty options that the designer can enable or disable. @public */
export interface ApprovalAssigneeToggle {
    kind: string;
    version: string;
    labelSnippet: string;
    /** Short label shown on the canvas. Defaults to the settings label. */
    summarySnippet?: string;
}

/** The exact source version owns its settings, summary and optional directory lookups. @public */
export interface ApprovalAssigneeEditor {
    kind: string;
    version: string;
    settingsComponent: string;
    summary: (
        options: ApprovalAssigneeOptions[],
        translate: (key: string, count?: number) => string,
        names?: ApprovalAssigneeNames,
    ) => string;
    directoryIds?: (options: ApprovalAssigneeOptions[], entity: 'user' | 'acl_role') => string[];
}

/** Options for one authored occurrence of a versioned assignee source. @public */
export type ApprovalAssigneeOptions = Record<string, ApprovalJsonValue>;

/** @public */
export interface ApprovalDesignerExtension {
    name: string;
    setup(
        context: CanvasExtensionContext<ApprovalDesignGraph>,
        nodeTypes: readonly ApprovalNodeDescriptor[],
    ): void | (() => void);
}

/** @private */
export default class ApprovalDesignerService {
    readonly conditionOperators = createConditionRegistry();

    private readonly presentations = new Map<string, ApprovalNodePresentation>();

    private readonly extensions = new Map<string, ApprovalDesignerExtension>();

    private readonly assigneeSources = new Map<string, ApprovalAssigneeEditor | ApprovalAssigneeToggle>();

    registerAssigneeEditor(editor: ApprovalAssigneeEditor): void {
        this.registerAssigneeSource(editor);
    }

    registerAssigneeToggle(toggle: ApprovalAssigneeToggle): void {
        this.registerAssigneeSource(toggle);
    }

    private registerAssigneeSource(source: ApprovalAssigneeEditor | ApprovalAssigneeToggle): void {
        const key = `${source.kind}@${source.version}`;
        if (this.assigneeSources.has(key)) {
            throw new Error(`Approval assignee source already registered: ${key}`);
        }

        this.assigneeSources.set(key, source);
    }

    getAssigneeEditors(): ApprovalAssigneeEditor[] {
        return Array.from(this.assigneeSources.values()).filter(
            (source): source is ApprovalAssigneeEditor => 'settingsComponent' in source,
        );
    }

    getAssigneeToggles(): ApprovalAssigneeToggle[] {
        return Array.from(this.assigneeSources.values()).filter(
            (source): source is ApprovalAssigneeToggle => 'labelSnippet' in source,
        );
    }

    /** Register a contribution for approval designer sessions opened after registration. */
    registerExtension(extension: ApprovalDesignerExtension): void {
        if (extension.name === APPROVAL_EDITING || this.extensions.has(extension.name)) {
            throw new Error(`Approval designer extension already registered: ${extension.name}`);
        }

        this.extensions.set(extension.name, extension);
    }

    createSession(
        document: ApprovalDesignGraph,
        options: CanvasSessionOptions,
        nodeTypes: ApprovalNodeDescriptor[] = [],
    ): CanvasEditorSession<ApprovalDesignGraph> {
        const session = new CanvasEditorSession(document, options);
        const descriptors = new Map(nodeTypes.map((type) => [type.key, type]));
        session.install(
            createApprovalEditing(
                (node) => this.getNode(`${node.type}@${node.typeVersion}`)?.removable !== false,
                descriptors,
            ),
        );

        for (const extension of this.extensions.values()) {
            session.install({ name: extension.name, setup: (context) => extension.setup(context, nodeTypes) });
        }

        return session;
    }

    registerNode(key: string, presentation: ApprovalNodePresentation): void {
        if (this.presentations.has(key)) {
            throw new Error(`Approval node presentation already registered: ${key}`);
        }

        this.presentations.set(key, presentation);
    }

    getNode(key: string): ApprovalNodePresentation | undefined {
        return this.presentations.get(key);
    }

    canShareBranchInput(node: ApprovalDesignGraph['nodes'][number], portId: string): boolean {
        const input = node.ports.find((port) => port.direction === 'input' && port.id === portId);
        const presentation = this.getNode(`${node.type}@${node.typeVersion}`);
        return !!input && (input.cardinality === 'many' || presentation?.sharedBranchInputs?.includes(portId) === true);
    }

    nodeViews(
        graph: ApprovalDesignGraph,
        catalog: ApprovalDesignCatalog,
        { businessType, assigneeNames }: { businessType?: string; assigneeNames?: ApprovalAssigneeNames },
        translate: (key: string, count?: number) => string | undefined,
    ): Record<string, ApprovalNodeView> {
        const types = new Map(catalog.nodeTypes.map((node) => [node.key, node]));
        const business = catalog.businessTypes.find(
            (item) => item.type === businessType && item.formSchemaId === graph.meta.formSchemaRef,
        );
        const views = new Map<string, ApprovalNodeView>();
        for (const node of graph.nodes) {
            const key = `${node.type}@${node.typeVersion}`;
            const presentation = this.getNode(key);
            const view = presentation?.view?.(
                node,
                (name, count) => {
                    if (business && name === business.type) {
                        return business.label ?? translate(business.labelSnippet, count) ?? name;
                    }
                    return translate(name, count) ?? name;
                },
                business,
                assigneeNames,
            );
            const fixed = baseNodeView(node.ports, presentation, translate);
            views.set(node.id, {
                ...fixed,
                ...view,
                ...(fixed.outputLabels ? { outputLabels: { ...fixed.outputLabels, ...view?.outputLabels } } : {}),
                title: node.name ?? view?.title ?? translate(types.get(key)?.labelSnippet ?? key) ?? key,
            });
        }
        return Object.fromEntries(views);
    }

    createNode(descriptor: ApprovalNodeDescriptor, position: ApprovalDesignGraph['nodes'][number]['position']) {
        const presentation = this.presentations.get(descriptor.key);
        const config = presentation?.initialConfiguration() ?? {};
        const fixed = Object.entries(descriptor.ports).map(([id, direction]) => ({
            id,
            direction,
            channel: 'control' as const,
            cardinality: presentation?.portCardinality?.[id] ?? 'one',
        }));

        return {
            id: Shopwell.Utils.createId(),
            type: descriptor.type,
            typeVersion: descriptor.version,
            config,
            ports: configuredNodePorts(descriptor, config, fixed),
            position,
            extensions: {},
        };
    }
}

/** @private */
export function baseNodeView(
    ports: ApprovalDesignGraph['nodes'][number]['ports'],
    presentation: ApprovalNodePresentation | undefined,
    translate: (key: string) => string | undefined,
): Partial<ApprovalNodeView> {
    const view: Partial<ApprovalNodeView> = {
        icon: presentation?.icon ?? presentation?.picker?.icon,
        shape: presentation?.shape,
    };
    const snippets = presentation?.outputLabelSnippets;
    if (!snippets) {
        return view;
    }

    const outputs = ports.filter(({ direction }) => direction === 'output').map(({ id }) => id);
    const labels = new Map<string, string>();
    for (const id of outputs) {
        if (Object.hasOwn(snippets, id)) {
            labels.set(id, translate(snippets[id]) ?? id);
        }
    }

    if (labels.size) {
        view.outputOrder = outputs;
        view.outputLabels = Object.fromEntries(labels);
    }

    return view;
}
