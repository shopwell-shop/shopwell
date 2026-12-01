/** @sw-package framework */
import { computed, inject, shallowRef, watch, type Ref } from 'vue';
import type { ApprovalDesignGraph } from '../approval-flow-design.types';
/** @private */
export function useApprovalAssigneeNames(graph: Ref<ApprovalDesignGraph | null>) {
    const repositoryFactory = inject('repositoryFactory', () => Shopwell.Service('repositoryFactory'), true);
    const designer = inject('approvalDesignerService', () => Shopwell.Service('approvalDesignerService'), true);
    const acl = inject('acl', () => Shopwell.Service('acl'), true);

    function namesFor(entity: 'user' | 'acl_role') {
        const names = shallowRef<Record<string, string>>({});
        const ids = computed((previous?: string[]) => {
            const selected = (graph.value?.nodes ?? []).flatMap(
                (node) => designer.getNode(`${node.type}@${node.typeVersion}`)?.directoryIds?.(node, entity) ?? [],
            );
            const current = acl.can(entity + ':read') ? [...new Set(selected)].sort() : [];
            return previous?.length === current.length && previous.every((id, i) => id === current[i]) ? previous : current;
        });
        watch(
            ids,
            async (selected, _, onCleanup) => {
                let current = true;
                onCleanup(() => {
                    current = false;
                });
                names.value = Object.fromEntries(
                    selected.filter((id) => names.value[id]).map((id) => [id, names.value[id]]),
                );
                const missing = selected.filter((id) => !names.value[id]);
                if (!missing.length) {
                    return;
                }
                const criteria = new Shopwell.Data.Criteria(1, missing.length).setIds(missing);
                criteria.addFields('id', 'name');
                try {
                    const entries = await repositoryFactory.create(entity).search(criteria, Shopwell.Context.api);
                    if (current) {
                        names.value = {
                            ...names.value,
                            ...Object.fromEntries(entries.map((entry) => [entry.id, entry.name])),
                        };
                    }
                } catch {
                    // The card keeps its count when a directory is unavailable.
                }
            },
            { immediate: true },
        );
        return names;
    }
    const users = namesFor('user');
    const roles = namesFor('acl_role');
    return computed(() => ({ users: users.value, roles: roles.value }));
}
