/** @sw-package framework */
import { fromMinorUnits } from 'src/core/service/utils/currency.utils';
import type { ApprovalBusinessDescriptor, ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import type ApprovalDesignerService from './approval-designer.service';
import type { ApprovalNodeInsertion } from './approval-designer.service';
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
    value?: number | string | boolean;
    currencyField?: string;
    currency?: string;
};

/** @private */
export type ConditionBranch = { id: string; label: string; groups: ConditionRule[][] };

/** @private */
export type ConditionField = {
    type: 'integer' | 'number' | 'string' | 'array' | 'boolean';
    format?: string;
    options?: { value: string; label: string }[];
    title?: string;
    'x-shopwell-label-snippet'?: string;
    'x-shopwell-condition'?: { operators: string[]; currencyField?: string; labelSnippet?: string };
};

type ChoiceSchema = { type?: string; oneOf?: { const?: unknown; title?: unknown }[] };
type ConditionProperty = Omit<ConditionField, 'options'> & ChoiceSchema & { items?: ChoiceSchema };

const dateOperators = ['before', 'on', 'after'];

function choiceOptions(property: ConditionProperty): ConditionField['options'] {
    const choices = property.type === 'array' ? property.items : property;
    if (choices?.type !== 'string' || !Array.isArray(choices.oneOf) || !choices.oneOf.length) {
        return undefined;
    }
    const options = [];
    for (const choice of choices.oneOf) {
        if (typeof choice?.const !== 'string' || typeof choice.title !== 'string') {
            return undefined;
        }
        options.push({ value: choice.const, label: choice.title });
    }
    return options;
}

function conditionField(property: ConditionProperty): ConditionField {
    const options = choiceOptions(property);
    let operators: string[];
    if (options) {
        operators = ['selected', 'notSelected'];
    } else if (property.type === 'boolean') {
        const declaration = property['x-shopwell-condition'];
        return {
            ...property,
            'x-shopwell-condition': {
                ...declaration,
                operators: !declaration || declaration.operators.includes('=') ? ['='] : [],
            },
        };
    } else if (property.type === 'number' || property.type === 'integer') {
        operators = [
            '=',
            '!=',
            '<',
            '<=',
            '>',
            '>=',
        ];
    } else if (property.type === 'string' && property.format === 'date') {
        operators = dateOperators;
    } else {
        return property;
    }

    return { ...property, options, 'x-shopwell-condition': property['x-shopwell-condition'] ?? { operators } };
}

/** @private */
export function conditionFields(business?: ApprovalBusinessDescriptor): Record<string, ConditionField> {
    if (!business) {
        return {};
    }
    const schema = JSON.parse(business.formSchema) as { properties?: Record<string, ConditionProperty> };
    return Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([key, property]) => [key, conditionField(property)]),
    );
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
export function conditionOperatorLabel(operator: string, translate: (key: string) => string): string {
    if (operator === 'selected' || operator === 'notSelected' || dateOperators.includes(operator)) {
        return translate(`sw-approval-flow.condition.${operator}`);
    }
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

/** @private */
export function registerConditionNode(designer: ApprovalDesignerService): void {
    const insertCommand = 'approval:insert-condition';
    designer.registerNode('core:condition@1.0.0', {
        icon: 'regular-filter',
        exclusiveOutputs: true,
        settingsComponent: 'sw-approval-flow-condition-settings',
        initialConfiguration: () => ({ branches: [createConditionBranch()] }),
        insertCommand,
        view(node, translate, business) {
            const branches = node.config.branches as ConditionBranch[];
            const fields = conditionFields(business);
            function describe(rule: ConditionRule): string {
                if (!rule.field || !rule.operator || rule.value === undefined) {
                    return '';
                }
                const name = conditionFieldLabel(rule.field, fields[rule.field], translate);
                if (typeof rule.value === 'boolean') {
                    return `${name} ${conditionOperatorLabel(rule.operator, translate)} ${translate(rule.value ? 'global.default.yes' : 'global.default.no')}`;
                }
                const value =
                    rule.currency && typeof rule.value === 'number'
                        ? new Intl.NumberFormat(Shopwell.Store.get('session').currentLocale ?? 'en-US', {
                              maximumFractionDigits: 20,
                          }).format(Number(fromMinorUnits(rule.value, rule.currency))) +
                          ' ' +
                          rule.currency
                        : (fields[rule.field]?.options?.find((option) => option.value === rule.value)?.label ?? rule.value);
                return `${name} ${conditionOperatorLabel(rule.operator, translate)} ${value}`;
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
        },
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
