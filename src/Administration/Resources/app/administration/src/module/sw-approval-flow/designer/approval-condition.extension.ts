/** @sw-package framework */
import { fromMinorUnits } from 'src/core/service/utils/currency.utils';
import type {
    ApprovalBusinessDescriptor,
    ApprovalDesignGraph,
    ApprovalJsonValue,
} from '../service/approval-flow-design.api.service';
import type ApprovalConditionRegistry from './approval-condition-registry';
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
    value?: number | string | boolean | string[] | Record<string, ApprovalJsonValue>;
    currencyField?: string;
    currency?: string;
};

/** @private */
export type ConditionBranch = { id: string; label: string; groups: ConditionRule[][] };

/** @public */
export type ConditionField = {
    type: 'integer' | 'number' | 'string' | 'array' | 'boolean';
    format?: string;
    items?: {
        type?: string;
        properties?: Record<string, { type?: string; title?: string }>;
        'x-shopwell-columns'?: string[];
    };
    options?: { value: string; label: string }[];
    title?: string;
    'x-shopwell-label-snippet'?: string;
    'x-shopwell-condition'?: { operators: string[]; currencyField?: string; labelSnippet?: string };
};

type ChoiceSchema = { type?: string; oneOf?: { const?: unknown; title?: unknown }[] };
type ConditionProperty = Omit<ConditionField, 'options'> & ChoiceSchema & { items?: ChoiceSchema };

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

/** @private */
export function conditionFields(
    registry: ApprovalConditionRegistry,
    business?: ApprovalBusinessDescriptor,
): Record<string, ConditionField> {
    if (!business) {
        return {};
    }
    const schema = JSON.parse(business.formSchema) as { properties?: Record<string, ConditionProperty> };
    return Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([key, property]) => {
            const field = { ...property, options: choiceOptions(property) };
            return [
                key,
                {
                    ...field,
                    'x-shopwell-condition': { ...field['x-shopwell-condition'], operators: registry.available(field) },
                },
            ];
        }),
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

function comparisonValue(rule: ConditionRule, field: ConditionField | undefined, translate: (key: string) => string) {
    if (Array.isArray(rule.value)) {
        const labels = new Map(field?.options?.map((option) => [option.value, option.label]));
        return new Intl.ListFormat(Shopwell.Store.get('session').currentLocale ?? 'en-US', { type: 'unit' }).format(
            rule.value.map((id) => labels.get(id) ?? id),
        );
    }
    if (typeof rule.value === 'object') {
        return '';
    }
    if (typeof rule.value === 'boolean') {
        return translate(rule.value ? 'global.default.yes' : 'global.default.no');
    }
    return rule.currency && typeof rule.value === 'number'
        ? new Intl.NumberFormat(Shopwell.Store.get('session').currentLocale ?? 'en-US', {
              maximumFractionDigits: 20,
          }).format(Number(fromMinorUnits(rule.value, rule.currency))) +
              ' ' +
              rule.currency
        : (field?.options?.find((option) => option.value === rule.value)?.label ?? rule.value);
}

function describeRule(
    rule: ConditionRule,
    fields: Record<string, ConditionField>,
    registry: ApprovalConditionRegistry,
    translate: (key: string) => string,
): string {
    if (!rule.field || !rule.operator) {
        return '';
    }
    const name = conditionFieldLabel(rule.field, fields[rule.field], translate);
    const operator = registry.get(rule.operator);
    const label = operator?.label(translate) ?? rule.operator;
    if (operator?.requiresValue === false) {
        return `${name} ${label}`;
    }
    if (operator?.describeValue && fields[rule.field]) {
        const description = operator.describeValue(rule.value, fields[rule.field]);
        return description ? `${name} · ${label} · ${description}` : '';
    }
    const value = comparisonValue(rule, fields[rule.field], translate);
    return value === undefined || value === '' ? '' : `${name} ${label} ${value}`;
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
            const registry = designer.conditionOperators;
            const fields = conditionFields(registry, business);
            function describeBranch({ groups }: ConditionBranch): string {
                const descriptions = groups.map((group) =>
                    group.map((rule) => describeRule(rule, fields, registry, translate)),
                );
                if (!groups.length || descriptions.some((group) => !group.length || group.includes(''))) {
                    return translate('sw-approval-flow.condition.incompleteRule');
                }
                return descriptions
                    .map((group) => group.join(` ${translate('sw-approval-flow.condition.all')} `))
                    .join(` ${translate('sw-approval-flow.condition.any')} `);
            }
            return {
                configurationIssues: business ? conditionDiagnostics(branches, fields, translate, registry) : [],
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
