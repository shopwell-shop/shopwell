/** @sw-package framework */
import { fromMinorUnits } from 'src/core/service/utils/currency.utils';
import type { ApprovalBusinessDescriptor, ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import type ApprovalDesignerService from './approval-designer.service';
import type { ApprovalNodeInsertion, ApprovalNodePresentation } from './approval-designer.service';
import { registerConditionBranchActions } from './approval-condition-branch';
import { registerConditionBranchOrder } from './approval-condition-branch-order';
import { registerConditionBranchRemoval } from './approval-condition-branch-removal';
import { conditionDiagnostics } from './approval-condition-diagnostics';
import { insertApprovalNode } from './approval-editing.extension';
import { findApprovalBranchPlacement, insertApprovalBranch } from './approval-branch-insertion';

/** @private */
export type ConditionRule = {
    field?: string;
    operator?: string;
    value?: number | string;
    currencyField?: string;
    currency?: string;
};

/** @private */
export type ConditionBranch = { id: string; label: string; groups: ConditionRule[][] };

/** @private */
export type ConditionField = {
    type: 'integer' | 'string';
    title?: string;
    'x-shopwell-label-snippet'?: string;
    'x-shopwell-condition'?: { operators: string[]; currencyField?: string; labelSnippet?: string };
};

/** @private */
export function conditionFields(business?: ApprovalBusinessDescriptor): Record<string, ConditionField> {
    if (!business) {
        return {};
    }
    const schema = JSON.parse(business.formSchema) as { properties?: Record<string, ConditionField> };
    return schema.properties ?? {};
}

/** @private */
export function conditionFieldLabel(
    name: string,
    field: ConditionField | undefined,
    translate: (key: string) => string,
): string {
    const snippet = field?.['x-shopwell-condition']?.labelSnippet ?? field?.['x-shopwell-label-snippet'];
    return snippet ? translate(snippet) : (field?.title ?? name);
}

/** @private */
export function conditionOperatorLabel(operator: string): string {
    const symbols: Record<string, string> = { '!=': '≠', '<=': '≤', '>=': '≥' };
    return symbols[operator] ?? operator;
}

function createConditionBranch(): ConditionBranch {
    return { id: Shopwell.Utils.createId(), label: '', groups: [[{}]] };
}

function insertConditionBeforeTarget(
    document: ApprovalDesignGraph,
    insertion: ApprovalNodeInsertion,
    designer: ApprovalDesignerService,
): void {
    const fallback = insertApprovalNode(document, insertion);
    if (!fallback || document.meta.editingMode !== 'oa') {
        return;
    }
    const target = document.nodes.find((node) => node.id === fallback.target);
    const input = target?.ports.find((port) => port.id === fallback.targetPort);
    if (!target || !input || !designer.canShareBranchInput(target, input.id)) {
        return;
    }

    input.cardinality = 'many';
    for (const port of insertion.node.ports) {
        if (port.direction === 'output' && port.id !== fallback.sourcePort) {
            document.connections.push({ ...fallback, id: Shopwell.Utils.createId(), sourcePort: port.id });
        }
    }
}

function formatValue(value: number | string, currency?: string): string {
    if (!currency || typeof value !== 'number') {
        return String(value);
    }
    const locale = Shopwell.Store.get('session').currentLocale ?? 'en-US';
    const amount = new Intl.NumberFormat(locale, { maximumFractionDigits: 20 }).format(
        Number(fromMinorUnits(value, currency)),
    );
    return `${amount} ${currency}`;
}

function unmatchedComparisons(
    branches: ConditionBranch[],
    paths: readonly string[],
    describeComparison: (rule: ConditionRule) => { condition: string; actual: string },
    translate: (key: string, count?: number) => string,
) {
    return paths.flatMap((path) => {
        const match = /^\/branches\/(\d+)\/groups\/(\d+)\/(\d+)\/(currency|value)$/.exec(path);
        if (!match) {
            return [];
        }
        const priority = Number(match[1]);
        const group = Number(match[2]);
        const branch = branches[priority];
        const rule = branch?.groups[group]?.[Number(match[3])];
        if (!rule) {
            return [];
        }

        const comparison: ConditionRule =
            match[4] === 'currency' ? { field: rule.currencyField, operator: '=', value: rule.currency } : rule;
        const label = branch.label || translate('sw-approval-flow.node.condition');
        const heading =
            branch.groups.length > 1 ? `${label} · ${translate('sw-approval-flow.preview.ruleGroup', group + 1)}` : label;
        return [{ heading: `${priority + 1}. ${heading}`, configurationPath: path, ...describeComparison(comparison) }];
    });
}

const conditionView: NonNullable<ApprovalNodePresentation['view']> = (node, translate, business) => {
    const branches = node.config.branches as ConditionBranch[];
    const fields = conditionFields(business);
    function describe(rule: ConditionRule): string {
        if (!rule.field || !rule.operator || rule.value === undefined) {
            return '';
        }
        const name = conditionFieldLabel(rule.field, fields[rule.field], translate);
        return `${name} ${conditionOperatorLabel(rule.operator)} ${formatValue(rule.value, rule.currency)}`;
    }
    function describeBranch({ groups }: ConditionBranch): string {
        const descriptions = groups.map((group) => group.map(describe));
        if (!groups.length || descriptions.some((group) => !group.length || group.includes(''))) {
            return translate('sw-approval-flow.condition.incompleteRule');
        }
        return descriptions
            .map((group) => group.join(` ${translate('sw-approval-flow.condition.all')} `))
            .join(` ${translate('sw-approval-flow.condition.any')} `);
    }
    return {
        configurationIssues: business ? conditionDiagnostics(branches, fields, translate) : [],
        explainOutput(output, path, form, unmatchedPaths = []) {
            function describeComparison(rule: ConditionRule) {
                const actual = form[rule.field ?? ''];
                return {
                    condition: describe(rule),
                    actual:
                        typeof actual === 'number' || typeof actual === 'string' ? formatValue(actual, rule.currency) : '',
                };
            }
            if (output === 'fallback' && path === '/branches') {
                return {
                    summary: translate('sw-approval-flow.preview.noMatch', branches.length),
                    comparisons: unmatchedComparisons(branches, unmatchedPaths, describeComparison, translate),
                };
            }
            const match = /^\/branches\/(\d+)\/groups\/(\d+)$/.exec(path);
            if (!match) {
                return;
            }
            const priority = Number(match[1]);
            const branch = branches[priority];
            const group = branch?.groups[Number(match[2])];
            if (branch?.id !== output || !group) {
                return;
            }
            return {
                summary: translate('sw-approval-flow.preview.matchedPriority', priority + 1),
                comparisons: group.map(describeComparison),
            };
        },
        outputOrder: [...branches.map((branch) => branch.id), 'fallback'],
        outputDescriptions: {
            fallback: translate('sw-approval-flow.condition.fallbackDescription'),
            ...Object.fromEntries(branches.map((branch) => [branch.id, describeBranch(branch)])),
        },
        summary: translate('sw-approval-flow.condition.branchCount', branches.length + 1),
        outputLabels: {
            fallback: translate('sw-approval-flow.condition.fallback'),
            ...Object.fromEntries(
                branches.map((branch) => [branch.id, branch.label || translate('sw-approval-flow.node.condition')]),
            ),
        },
    };
};

/** @private */
export function registerConditionNode(designer: ApprovalDesignerService): void {
    const insertCommand = 'approval:insert-condition';
    designer.registerNode('core:condition@1.0.0', {
        icon: 'regular-filter',
        exclusiveOutputs: true,
        settingsComponent: 'sw-approval-flow-condition-settings',
        initialConfiguration: () => ({ branches: [createConditionBranch()] }),
        insertCommand,
        view: conditionView,
    });
    designer.registerExtension({
        name: 'approval:condition',
        setup(context, nodeTypes) {
            registerConditionBranchActions(context, nodeTypes, designer);
            registerConditionBranchOrder(context);
            registerConditionBranchRemoval(context, designer);
            const { commands } = context;
            commands.register({
                name: insertCommand,
                canExecute: ({ document }, payload) =>
                    document.connections.some((edge) => edge.id === (payload as ApprovalNodeInsertion).connectionId),
                execute(document, payload) {
                    const insertion = payload as ApprovalNodeInsertion;
                    const placement = findApprovalBranchPlacement(document, insertion.connectionId, designer);
                    if (!placement) {
                        insertConditionBeforeTarget(document, insertion, designer);
                        return document;
                    }
                    const [branch] = insertion.node.config.branches as ConditionBranch[];
                    return insertApprovalBranch(document, insertion, placement, { original: 'fallback', added: branch.id });
                },
            });
        },
    });
}
