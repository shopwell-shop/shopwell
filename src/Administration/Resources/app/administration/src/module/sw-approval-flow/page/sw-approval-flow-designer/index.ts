/** @sw-package framework */
import type { RouteLocationNormalized } from 'vue-router';
import type { HttpError } from 'src/core/factory/http-client.types';
import { useApprovalAssigneeNames } from '../../designer/use-approval-assignee-names';
import { useApprovalEditorSession, type ApprovalConnectionEndpoints } from '../../designer/approval-editor-session';
import { nodeSearchOptions } from '../../designer/approval-node-search';
import { createApprovalDesignGraph } from '../../designer/approval-design-graph';
import { configurationDiagnostics, graphDiagnosticTarget } from '../../designer/approval-graph-diagnostic';
import { APPROVAL_NODE_STEP } from '../../designer/approval-editing.extension';
import type { ApprovalCanvasControls } from '../../component/sw-approval-flow-canvas';
import type { ApprovalNodePickerOption } from '../../component/sw-approval-flow-node-picker';
import type { ApprovalNodeInsertion, ApprovalNodeView } from '../../designer/approval-designer.service';
import type {
    ApprovalDesignCatalog,
    ApprovalDesignDraft,
    ApprovalDesignGraph,
    ApprovalGraphDiagnostic,
    ApprovalNodeDescriptor,
    ApprovalJsonValue,
} from '../../approval-flow-design.types';
import template from './sw-approval-flow-designer.html.twig';
import './sw-approval-flow-designer.scss';

const TERMINAL_NODE_TYPES = ['core:start', 'core:end'];

type CanvasMenu = { anchor: HTMLElement | SVGElement } & (
    | { kind: 'find' }
    | { kind: 'insert'; connectionId: string | null }
    | { kind: 'node-menu'; target: { nodeId: string } }
    | { kind: 'edge-menu'; target: { connectionId: string } }
);

interface NodeOption extends ApprovalNodePickerOption {
    descriptor: ApprovalNodeDescriptor;
    insertCommand?: string;
    when?: (document: ApprovalDesignGraph, connectionId?: string) => boolean;
}

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    inject: [
        'repositoryFactory',
        'approvalDesignerService',
        'approvalFlowDesignApiService',
        'acl',
    ],
    props: {
        definitionId: { type: String, default: null },
    },

    setup() {
        const editor = useApprovalEditorSession();
        return { ...editor, assigneeNames: useApprovalAssigneeNames(editor.graph) };
    },

    data() {
        return {
            catalog: null as ApprovalDesignCatalog | null,
            savedDiagnostics: [] as ApprovalGraphDiagnostic[],
            settingsFocus: null as { path?: string; output?: string } | null,
            revision: null as number | null,
            canvasMenu: null as CanvasMenu | null,
            isLoading: false,
            isSaving: false,
            loadError: false,
            saveError: null as string | null,
            loadSequence: 0,
            showDiagnostics: false,
            showDraftSettings: true,
        };
    },

    computed: {
        diagnostics(): ApprovalGraphDiagnostic[] {
            const saved = this.savedDiagnostics.map((item) => ({ ...item, message: this.diagnosticMessage(item) }));
            return saved.concat(configurationDiagnostics(this.graph, this.nodeViews));
        },
        canEdit(): boolean {
            return this.acl.can(this.definitionId ? 'approval_flow_definition.editor' : 'approval_flow_definition.creator');
        },
        readOnly(): boolean {
            return !this.canEdit || this.isSaving;
        },
        selectedNodeId(): string | null {
            return this.editorState?.selection.nodeId ?? null;
        },
        selectedConnection(): string | null {
            return this.editorState?.selection.connectionId ?? null;
        },
        toolbarActions() {
            return this.editorState ? (this.editorSession?.actions('toolbar') ?? []) : [];
        },
        panels() {
            const nodeId = this.selectedNodeId ?? undefined;
            const connectionId = this.selectedConnection ?? undefined;
            return this.editorState ? (this.editorSession?.components('panel', { nodeId, connectionId }) ?? []) : [];
        },
        showSettings(): boolean {
            return (
                (!this.definitionId && this.showDraftSettings) ||
                this.selectedNodeId !== null ||
                this.selectedConnection !== null ||
                this.panels.length > 0
            );
        },
        settingsTitle(): string {
            return this.selectedNodeId
                ? (this.nodeViews[this.selectedNodeId]?.title ?? this.$t('sw-approval-flow.designer.settings'))
                : this.$t('sw-approval-flow.designer.settings');
        },
        selectedNode() {
            return this.graph?.nodes.find((node) => node.id === this.selectedNodeId);
        },
        businessType(): string | undefined {
            const type = this.graph?.nodes.find((node) => node.type === 'core:start')?.config.businessType;

            return typeof type === 'string' ? type : undefined;
        },
        selectedSettings(): string | undefined {
            const node = this.selectedNode;
            if (!node || !this.catalog?.nodeTypes.some((type) => type.key === `${node.type}@${node.typeVersion}`)) {
                return undefined;
            }

            return this.approvalDesignerService.getNode(`${node.type}@${node.typeVersion}`)?.settingsComponent;
        },
        nodeViews(): Record<string, ApprovalNodeView> {
            if (!this.graph || !this.catalog) {
                return {};
            }
            return this.approvalDesignerService.nodeViews(
                this.graph,
                this.catalog,
                { businessType: this.businessType, assigneeNames: this.assigneeNames },
                (key, count) => (this.$te(key) ? this.$t(key, count ?? 1) : undefined),
            );
        },
        nodeOptions(): NodeOption[] {
            const options: NodeOption[] = [];

            for (const descriptor of this.catalog?.nodeTypes ?? []) {
                const presentation = this.approvalDesignerService.getNode(descriptor.key);
                if (!presentation || TERMINAL_NODE_TYPES.includes(descriptor.type)) {
                    continue;
                }

                const ports = Object.values(descriptor.ports);
                const inline = ports.length === 2 && ports.includes('input') && ports.includes('output');
                const label = descriptor.labelSnippet;
                const picker = presentation.picker ?? {};
                options.push({
                    value: descriptor.key,
                    descriptor,
                    label: this.$te(label) ? this.$t(label) : descriptor.key,
                    icon: picker.icon ?? presentation.icon ?? 'regular-square',
                    groupSnippet: picker.groupSnippet ?? 'sw-approval-flow.designer.nodeGroupSteps',
                    insertCommand: presentation.insertCommand ?? (inline ? 'approval:insert-node' : undefined),
                    when: picker.when,
                });
            }

            return options;
        },
        insertionOptions() {
            return this.nodeOptions.filter((option) => option.insertCommand);
        },
        nodeSearchOptions() {
            return this.graph && this.canvasMenu?.kind === 'find' ? nodeSearchOptions(this.graph, this.nodeViews) : [];
        },
        pickerOptions() {
            const document = this.graph;
            if (!document || this.canvasMenu?.kind !== 'insert') {
                return [];
            }

            const connectionId = this.canvasMenu.connectionId ?? undefined;
            const options = connectionId === undefined ? this.nodeOptions : this.insertionOptions;

            return options.filter((option) => option.when?.(document, connectionId) ?? true);
        },
        activeDialog() {
            return this.editorState ? this.editorSession?.activeDialog : null;
        },
        nodeActionIds(): string[] {
            if (!this.editorState || !this.editorSession) {
                return [];
            }

            const session = this.editorSession;
            return this.editorState.document.nodes
                .filter(({ id }) => session.actions('node-menu', { nodeId: id }).length > 0)
                .map(({ id }) => id);
        },
        canvasActions() {
            const menu = this.canvasMenu;
            if (!menu || !('target' in menu) || !this.editorState || !this.editorSession) {
                return [];
            }

            const session = this.editorSession;
            return session.actions(menu.kind, menu.target).map((action) => ({
                ...action,
                disabled: !session.canRunAction(action.name, menu.target),
            }));
        },
        showAddNodeButton(): boolean {
            return (
                this.nodeOptions.length > 0 &&
                (this.graph?.meta.editingMode === 'free' ||
                    !this.graph?.connections.length ||
                    this.nodeOptions.length !== this.insertionOptions.length)
            );
        },
    },

    watch: {
        definitionId: {
            immediate: true,
            handler: 'loadDesigner',
        },
        graph() {
            this.closeCanvasMenu();
            this.savedDiagnostics = [];
            if (!this.settingsFocus?.output) {
                this.settingsFocus = null;
            }
        },
        edgeActionIds(ids: string[]) {
            if (this.canvasMenu?.kind === 'edge-menu' && !ids.includes(this.canvasMenu.target.connectionId)) {
                this.closeCanvasMenu();
            }
        },
        'diagnostics.length'(count: number, previous: number) {
            if (count === 0 || previous === 0) {
                this.showDiagnostics = count > 0;
            }
        },
        readOnly(value: boolean) {
            if (value) {
                this.closeCanvasMenu();
            }
        },
    },

    beforeRouteLeave(this: { canLeave(): boolean }) {
        return this.canLeave();
    },

    beforeRouteUpdate(this: { canLeave(): boolean }, to: RouteLocationNormalized, from: RouteLocationNormalized) {
        return to.params.id === from.params.id || this.canLeave();
    },

    beforeUnmount() {
        this.loadSequence += 1;
    },

    methods: {
        canLeave(): boolean {
            return !this.isSaving && (!this.isDirty || window.confirm(this.$t('sw-approval-flow.designer.discard')));
        },

        async loadDesigner(): Promise<void> {
            const sequence = ++this.loadSequence;
            this.isLoading = true;
            this.loadError = false;
            this.saveError = null;
            try {
                const [catalog, draft] = await Promise.all([
                    this.approvalFlowDesignApiService.catalog(),
                    this.definitionId ? this.loadDraft(this.definitionId) : null,
                ]);
                if (sequence !== this.loadSequence) {
                    return;
                }

                this.catalog = catalog;
                this.revision = draft?.revision ?? null;
                const graph = draft
                    ? (JSON.parse(draft.graphJson) as ApprovalDesignGraph)
                    : createApprovalDesignGraph(catalog, this.approvalDesignerService);
                this.load(
                    this.approvalDesignerService.createSession(graph, { canEdit: () => !this.readOnly }, catalog.nodeTypes),
                    draft !== null,
                );
                if (draft) {
                    this.showLoadedDiagnostics(draft.diagnostics, sequence);
                } else {
                    this.selectNode(graph.nodes.find((node) => node.type === 'core:approval')?.id ?? null);
                }
            } catch {
                if (sequence === this.loadSequence) {
                    this.loadError = true;
                }
            } finally {
                if (sequence === this.loadSequence) {
                    this.isLoading = false;
                }
            }
        },

        showLoadedDiagnostics(diagnostics: ApprovalGraphDiagnostic[], sequence: number): void {
            void this.$nextTick(() => {
                if (sequence !== this.loadSequence) {
                    return;
                }

                this.setDiagnostics(diagnostics);
                const diagnostic = this.diagnostics.find(({ path }) => path === this.$route.query.diagnostic);
                const nodeId = this.$route.query.node;
                if (typeof nodeId === 'string' && this.graph?.nodes.some((node) => node.id === nodeId)) {
                    this.focusTarget('node', nodeId);
                } else if (diagnostic) {
                    this.focusDiagnostic(diagnostic.path);
                }
            });
        },

        diagnosticTarget(path: string) {
            return graphDiagnosticTarget(this.graph, path);
        },

        diagnosticMessage(diagnostic: ApprovalGraphDiagnostic): string {
            const key = `sw-approval-flow.designer.diagnostics.${diagnostic.code}`;

            return this.$te(key) ? this.$t(key) : diagnostic.message;
        },

        focusDiagnostic(path: string): void {
            const target = this.diagnosticTarget(path);
            if (!target) {
                return;
            }

            this.focusTarget(target.kind, target.id, target.kind === 'node' ? target.configPath : undefined);
        },

        focusTarget(kind: 'node' | 'connection', id: string, configPath?: string): void {
            this.closeCanvasMenu(true);
            if (kind === 'node') {
                this.selectNode(id);
                if (configPath) {
                    this.settingsFocus = { path: configPath };
                }
            } else {
                this.selectConnection(id);
            }

            void this.$nextTick(() => {
                (this.$refs.canvas as ApprovalCanvasControls | undefined)?.focus(kind, id);
            });
        },

        async loadDraft(definitionId: string) {
            const repository = this.repositoryFactory.create('approval_flow_definition');
            const criteria = new Shopwell.Data.Criteria();
            criteria.addAssociation('draft');
            criteria.addIncludes({
                approval_flow_definition: ['id', 'draft'],
                approval_flow_draft: ['definitionId', 'revision', 'graphJson'],
            });
            const definition = await repository.get(
                definitionId as EntityKey<'approval_flow_definition'>,
                Shopwell.Context.api,
                criteria,
            );
            const draft = definition?.draft;
            if (!draft) {
                throw new Error('The definition has no draft.');
            }

            const diagnostics = await this.approvalFlowDesignApiService.diagnose(draft.graphJson);

            return { revision: draft.revision, graphJson: draft.graphJson, diagnostics };
        },

        selectNode(id: string | null): void {
            this.settingsFocus = null;
            this.editorSession?.selectNode(id);
        },

        selectOutput(owner: string, output: string): void {
            this.selectNode(owner);
            this.settingsFocus = { output };
        },

        selectConnection(id: string): void {
            this.editorSession?.selectConnection(id);
        },

        closeSettings(): void {
            this.showDraftSettings = false;
            this.selectNode(null);
        },

        openNodePicker(connectionId: string | null, anchor: HTMLElement | SVGElement): void {
            if (!this.readOnly) {
                this.openCanvasMenu({ kind: 'insert', connectionId, anchor });
            }
        },

        openNodeActions(nodeId: string, anchor: SVGElement): void {
            this.openCanvasMenu({ kind: 'node-menu', target: { nodeId }, anchor });
        },

        openEdgeActions(connectionId: string, anchor: SVGElement): void {
            this.openCanvasMenu({ kind: 'edge-menu', target: { connectionId }, anchor });
        },

        openCanvasMenu(menu: CanvasMenu): void {
            const toggle = this.canvasMenu?.anchor === menu.anchor;
            this.closeCanvasMenu();
            if (toggle) {
                return;
            }

            this.canvasMenu = menu;
            menu.anchor.setAttribute('aria-expanded', 'true');
            menu.anchor.toggleAttribute('data-menu-open', true);
            if ('target' in menu) {
                void this.$nextTick(() => {
                    const content = this.$refs.canvasMenuContent as HTMLElement | undefined;
                    content?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
                });
            }
        },

        closeCanvasMenu(restoreFocus = false): void {
            const anchor = this.canvasMenu?.anchor;
            if (anchor) {
                anchor.setAttribute('aria-expanded', 'false');
                anchor.removeAttribute('data-menu-open');
                if (restoreFocus) {
                    anchor.focus();
                }
            }

            this.canvasMenu = null;
        },

        runCanvasAction(name: string): void {
            if (!this.canvasMenu || !('target' in this.canvasMenu)) {
                return;
            }

            const { target } = this.canvasMenu;
            this.closeCanvasMenu(true);
            this.editorSession?.runAction(name, target);
        },

        chooseNode(type: string): void {
            const option = this.pickerOptions.find(({ value }) => value === type);
            if (this.canvasMenu?.kind !== 'insert' || !option || !this.graph) {
                return;
            }

            const { connectionId } = this.canvasMenu;
            if (connectionId !== null && option.insertCommand) {
                const node = this.approvalDesignerService.createNode(option.descriptor, { x: 0, y: 0 });
                const insertion: ApprovalNodeInsertion = { connectionId, node, nextConnectionId: Shopwell.Utils.createId() };

                if (this.editorSession?.execute(option.insertCommand, insertion)) {
                    this.selectNode(node.id);
                }

                return;
            }

            const interiorNodes = this.graph.nodes.filter((node) => !TERMINAL_NODE_TYPES.includes(node.type));
            const lastNode = this.selectedNode ?? interiorNodes.at(-1);
            const position = {
                x: (lastNode?.position.x ?? 0) + APPROVAL_NODE_STEP * 2,
                y: lastNode?.position.y ?? 0,
            };
            const node = this.approvalDesignerService.createNode(option.descriptor, position);
            if (this.execute('approval:add-node', node)) {
                this.selectNode(node.id);
            }
        },

        moveNode(id: string, position: { x: number; y: number }): void {
            this.execute('approval:move-node', { id, position });
        },

        connect(endpoints: ApprovalConnectionEndpoints): void {
            this.execute('approval:connect', {
                id: Shopwell.Utils.createId(),
                ...endpoints,
                condition: { kind: 'always' },
                extensions: {},
            });
        },

        updateConfiguration(config: Record<string, ApprovalJsonValue>): void {
            if (this.selectedNodeId) {
                this.execute('approval:set-configuration', { id: this.selectedNodeId, config });
            }
        },

        selectBusiness(type: string, schemaId?: string): void {
            const business = this.catalog?.businessTypes.find(
                (item) => item.type === type && (schemaId === undefined || item.formSchemaId === schemaId),
            );
            if (business) {
                this.execute('approval:set-business', { type, formSchemaId: business.formSchemaId });
            }
        },

        setName(name: string): void {
            if (!this.definitionId) {
                this.execute('approval:set-name', name);
            }
        },

        async saveDraft(): Promise<void> {
            if (!this.graph || this.readOnly || !this.isDirty || !this.graph.meta.name.trim()) {
                return;
            }

            const sequence = this.loadSequence;
            const graphJson = JSON.stringify(this.graph);
            this.isSaving = true;
            this.saveError = null;
            let createdId: string | undefined;
            try {
                const saved =
                    this.definitionId && this.revision !== null
                        ? await this.approvalFlowDesignApiService.saveDraft(this.definitionId, this.revision, graphJson)
                        : await this.approvalFlowDesignApiService.createDraft(this.graph.meta.name.trim(), graphJson);
                if (sequence !== this.loadSequence) {
                    return;
                }

                this.onSaved(saved, graphJson);
                if (!this.definitionId) {
                    createdId = saved.definitionId;
                }
            } catch (error) {
                if (sequence === this.loadSequence) {
                    this.saveError = (error as HttpError).response?.status === 409 ? 'conflict' : 'saveError';
                }
            } finally {
                this.isSaving = false;
            }

            if (createdId) {
                await this.$router.replace({ name: 'sw.approval.flow.designer', params: { id: createdId } });
            }
        },

        onSaved(saved: ApprovalDesignDraft, graphJson: string): void {
            this.acceptSaved(graphJson);
            this.revision = saved.revision;
            this.setDiagnostics(saved.diagnostics);
        },

        setDiagnostics(diagnostics: ApprovalGraphDiagnostic[]): void {
            this.savedDiagnostics = diagnostics;
            this.showDiagnostics = this.diagnostics.length > 0;
        },
    },
});
