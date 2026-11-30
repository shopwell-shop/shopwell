/** @sw-package framework */
import { shallowMount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { reactive, ref, type ComponentPublicInstance } from 'vue';
import type { ApprovalPage, ApprovalView } from '../../approval-flow.types';

const mockNotifyError = jest.fn();
jest.mock('src/app/composables/use-notification', () => () => ({ createNotificationError: mockNotifyError }));

const request = {
    id: 'request-one' as EntityKey<'approval_flow_request'>,
    title: 'Transfer approval',
    businessType: 'payment:transfer',
    businessId: 'transfer-one',
    submissionRound: 1,
    instanceId: 'instance-one' as EntityKey<'approval_flow_instance'>,
    initiatorId: 'author' as EntityKey<'user'>,
    initiatorName: 'Alice',
    createdAt: '2026-11-24T08:00:00+00:00' as EntitySchema.DateTime,
    status: 'running',
    outcome: null,
    aggregateVersion: 2,
} as const;

async function createWrapper(search = jest.fn().mockResolvedValue({ data: [request], meta: { total: 26 } })) {
    const route = reactive({ name: 'sw.approval.flow.todo', query: {} as Record<string, string> });
    const searchDrafts = jest.fn().mockResolvedValue({
        data: [{ id: 'draft', title: 'Purchase', revision: 3, updatedAt: '2026-11-24T08:00:00Z' }],
        meta: { total: 1 },
    });
    const renameDraft = jest.fn().mockResolvedValue(undefined);
    const deleteDraft = jest.fn().mockResolvedValue(undefined);
    const replace = jest.fn();
    const push = jest.fn();
    const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-list', { sync: true }), {
        props: { view: 'todo' },
        global: {
            provide: {
                approvalFlowApiService: { search, searchDrafts, deleteDraft, renameDraft },
                acl: { can: () => true },
            },
            mocks: { $route: route, $router: { push, replace } },
            stubs: {
                'sw-page': {
                    template:
                        '<div><header><slot name="search-bar"/></header><slot name="smart-bar-header"/><slot name="smart-bar-actions"/><slot name="content"/></div>',
                },
                'sw-search-bar': {
                    name: 'sw-search-bar',
                    props: ['initialSearch', 'initialSearchType'],
                    template: `<input :value="initialSearch" @input="$emit('search', $event.target.value)"/>`,
                },
                'mt-data-table': {
                    name: 'mt-data-table',
                    props: [
                        'dataSource',
                        'columns',
                        'currentPage',
                        'paginationTotalItems',
                        'isLoading',
                        'disableSearch',
                        'enableReload',
                    ],
                    template: `
                        <div>
                            <button v-if="enableReload" aria-label="reload-data" @click="$emit('reload')"/>
                            <slot name="toolbar"/>
                            <div v-for="data in dataSource" :key="data.id">
                                <slot name="column-title" :data="data"/>
                                <slot name="column-initiatorName" :data="data"/>
                                <div v-if="columns.some(column => column.property === 'dueAt')" class="deadline">
                                    <slot name="column-dueAt" :data="data"/>
                                </div>
                                <slot name="row-actions" :data="data"/>
                            </div>
                            <slot v-if="!isLoading && dataSource.length === 0" name="empty-state"/>
                            <output class="table-page">{{ currentPage }}</output>
                            <button v-if="paginationTotalItems" class="next-page" @click="$emit('pagination-current-page-change', currentPage + 1)">Next</button>
                        </div>`,
                },
                'router-link': { props: ['to'], template: '<a :data-route="to.name"><slot/></a>' },
                'mt-button': { template: '<button><slot/></button>' },
                'mt-popover': {
                    setup() {
                        const open = ref(false);
                        const toggle = () => {
                            open.value = !open.value;
                        };

                        return { open, toggle };
                    },
                    template: `
                        <div>
                            <slot name="trigger" :toggleFloatingUi="toggle" :isOpened="open"/>
                            <slot v-if="open" name="popover-items__base" :toggleFloatingUi="toggle"/>
                        </div>`,
                },
                'mt-popover-item': {
                    props: ['label', 'onLabelClick'],
                    template: '<button class="status-option" :data-label="label" @click="onLabelClick">{{ label }}</button>',
                },
                'mt-modal-root': {
                    template: `<div role="dialog"><slot/><button data-close @click="$emit('change', false)"/></div>`,
                },
                'mt-text-field': {
                    props: ['modelValue'],
                    template: `<input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />`,
                },
                'mt-modal': { template: '<div><slot/><slot name="footer"/></div>' },
                'mt-modal-action': { template: '<button data-confirm><slot/></button>' },
                'mt-modal-close': true,
                'sw-approval-flow-task-deadline': { props: ['dueAt'], template: '<time>{{ dueAt }}</time>' },
                'mt-dropdown-menu-root': { template: '<div><slot/></div>' },
                'mt-dropdown-menu-trigger': { template: '<span><slot/></span>' },
                'mt-dropdown-menu-portal': { template: '<div><slot/></div>' },
                'mt-action-menu': { template: '<div><slot/></div>' },
                'mt-action-menu-item': { template: `<button @click="$emit('select')"><slot/></button>` },
                'mt-icon': true,
                'mt-banner': { template: '<section role="alert"><slot/></section>' },
                'mt-empty-state': { props: ['headline'], template: '<p class="empty">{{ headline }}</p>' },
                'mt-tabs': {
                    template: `<button class="change-view" @click="$emit('new-item-active', 'started')">My requests</button>`,
                },
            },
        },
    });
    await flushPromises();
    return {
        wrapper: wrapper as unknown as VueWrapper<ComponentPublicInstance<{ view: ApprovalView | 'drafts' }>>,
        search,
        searchDrafts,
        renameDraft,
        deleteDraft,
        replace,
        route,
        push,
    };
}

describe('personal approval list', () => {
    it('shows a deadline column only for pending requests', async () => {
        const dueAt = '2026-12-01T08:00:00Z';
        const search = jest.fn().mockResolvedValue({
            data: [request, { ...request, id: 'timed', dueAt }],
            meta: { total: 2 },
        });
        const { wrapper } = await createWrapper(search);
        expect(wrapper.findAll('.deadline').map((cell) => cell.text())).toEqual(['—', dueAt]);

        await wrapper.setProps({ view: 'done' });
        expect(wrapper.find('.deadline').exists()).toBe(false);
    });

    it('lists private drafts separately and opens their editor from the row menu', async () => {
        const { wrapper, search, searchDrafts, push } = await createWrapper();
        await wrapper.setProps({ view: 'drafts' });
        await flushPromises();
        expect(search).toHaveBeenCalledTimes(1);
        expect(searchDrafts).toHaveBeenCalledWith({ limit: 25, offset: 0 });
        expect(wrapper.text()).toContain('Purchase');
        await wrapper.get('[data-action="view"]').trigger('click');
        expect(push).toHaveBeenCalledWith({ name: 'sw.approval.flow.drafts', query: { draft: 'draft' } });
    });

    it('renames a draft from the row menu and reloads the filtered list', async () => {
        const { wrapper, route, renameDraft, searchDrafts } = await createWrapper();
        expect(wrapper.find('[data-action="rename"]').exists()).toBe(false);
        route.query = { term: 'Purchase' };
        await wrapper.setProps({ view: 'drafts' });
        await flushPromises();
        await wrapper.get('[data-action="rename"]').trigger('click');
        const name = wrapper.get<HTMLInputElement>('[role="dialog"] input');
        expect(name.element.value).toBe('Purchase');
        expect(wrapper.get('[data-confirm]').attributes('disabled')).toBeDefined();
        await name.setValue('   ');
        await wrapper.get('[role="dialog"] form').trigger('submit');
        expect(renameDraft).not.toHaveBeenCalled();
        await name.setValue('  Purchase for Berlin  ');
        searchDrafts.mockResolvedValueOnce({
            data: [{ id: 'draft', title: 'Purchase for Berlin', revision: 4 }],
            meta: { total: 1 },
        });
        await wrapper.get('[role="dialog"] form').trigger('submit');
        await flushPromises();
        expect(renameDraft).toHaveBeenCalledWith('draft', 3, 'Purchase for Berlin');
        expect(searchDrafts).toHaveBeenLastCalledWith({ limit: 25, offset: 0, term: 'Purchase' });
        expect(wrapper.get('a').text()).toBe('Purchase for Berlin');
    });

    it('deletes only after confirmation and returns from an empty last page', async () => {
        const { wrapper, deleteDraft, searchDrafts, route, replace } = await createWrapper();
        expect(wrapper.find('[data-action="delete"]').exists()).toBe(false);
        route.query = { term: 'Purchase', page: '2', limit: '10' };
        searchDrafts.mockResolvedValueOnce({ data: [{ id: 'draft', title: 'Purchase', revision: 3 }], meta: { total: 11 } });
        await wrapper.setProps({ view: 'drafts' });
        await flushPromises();
        await wrapper.get('[data-action="delete"]').trigger('click');
        await wrapper.get('[data-close]').trigger('click');
        expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
        expect(deleteDraft).not.toHaveBeenCalled();

        await wrapper.get('[data-action="delete"]').trigger('click');
        searchDrafts.mockResolvedValueOnce({ data: [], meta: { total: 10 } });
        await wrapper.get('[data-confirm]').trigger('click');
        await flushPromises();
        expect(deleteDraft).toHaveBeenCalledWith('draft', 3);
        expect(replace).toHaveBeenCalledWith({ query: { term: 'Purchase', page: '1', limit: '10' } });
        expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    });

    it('refreshes a changed draft and requires a new confirmation before deleting its newer revision', async () => {
        const { wrapper, deleteDraft, searchDrafts } = await createWrapper();
        await wrapper.setProps({ view: 'drafts' });
        await flushPromises();
        await wrapper.get('[data-action="delete"]').trigger('click');
        deleteDraft.mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } });
        searchDrafts.mockResolvedValueOnce({
            data: [{ id: 'draft', title: 'New details', revision: 4 }],
            meta: { total: 1 },
        });
        await wrapper.get('[data-confirm]').trigger('click');
        await flushPromises();
        expect(mockNotifyError).toHaveBeenCalledWith({ message: 'sw-approval-flow.list.draftConflict' });
        expect(wrapper.text()).toContain('New details');
        expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
        expect(deleteDraft.mock.calls).toEqual([['draft', 3]]);
    });

    it('loads the selected inbox and links readable summaries to their details', async () => {
        const { wrapper, search } = await createWrapper();

        expect(search).toHaveBeenCalledWith({ view: 'todo', limit: 25, offset: 0 });
        expect(wrapper.text()).toContain('Transfer approval');
        expect(wrapper.text()).toContain('Alice');
        expect(wrapper.find('a').attributes('data-route')).toBe('sw.approval.flow.detail');
        expect(wrapper.get('[data-action="view"]').attributes('aria-label')).toBe('global.default.view');
        expect(wrapper.find('.status-option').exists()).toBe(false);
        expect(wrapper.text()).not.toContain('instance-one');
    });

    it('opens a request from the view icon with the current list query', async () => {
        const { wrapper, route, push } = await createWrapper();
        route.query = { page: '2', term: 'Transfer' };
        await flushPromises();
        await wrapper.get('[data-action="view"]').trigger('click');

        expect(push).toHaveBeenCalledWith({
            name: 'sw.approval.flow.detail',
            params: { id: request.id },
            query: { page: '2', term: 'Transfer', view: 'todo' },
        });
    });

    it('reads page and status from the route and resets them when changing inbox', async () => {
        const { wrapper, search, route, push } = await createWrapper();
        route.query = { page: '3', limit: '10', status: 'completed' };
        await wrapper.setProps({ view: 'done' });
        await flushPromises();

        expect(search).toHaveBeenLastCalledWith({ view: 'done', limit: 10, offset: 20, status: 'completed' });
        expect(wrapper.find('.status-option').exists()).toBe(false);
        await wrapper.get('button[aria-expanded="false"]').trigger('click');
        expect(wrapper.findAll('.status-option').map((option) => option.text())).toContain(
            'sw-approval-flow.status.completed',
        );
        await wrapper.find('.change-view').trigger('click');
        await flushPromises();
        expect(push).toHaveBeenLastCalledWith({ name: 'sw.approval.flow.started', query: { limit: '10' } });
    });

    it('uses the page header search and returns to the first page of filtered results', async () => {
        const { wrapper, route, search, push } = await createWrapper();

        route.query = { term: 'Transfer', status: 'running', page: '3', limit: '10' };
        await flushPromises();

        expect(wrapper.get<HTMLInputElement>('header input').element.value).toBe('Transfer');
        expect(search).toHaveBeenLastCalledWith({
            view: 'todo',
            limit: 10,
            offset: 20,
            status: 'running',
            term: 'Transfer',
        });

        expect(wrapper.getComponent({ name: 'mt-data-table' }).props('disableSearch')).toBe(true);
        expect(wrapper.getComponent({ name: 'sw-search-bar' }).props('initialSearchType')).toBe('approval_flow_request');
        await wrapper.get('header input').setValue(' bank transfer ');
        expect(push).toHaveBeenLastCalledWith({
            name: 'sw.approval.flow.todo',
            query: { limit: '10', status: 'running', term: 'bank transfer' },
        });

        await wrapper.get('header input').setValue('');
        expect(push).toHaveBeenLastCalledWith({
            name: 'sw.approval.flow.todo',
            query: { limit: '10', status: 'running' },
        });
    });

    it('keeps pagination available when the selected page is past the last result', async () => {
        const { wrapper } = await createWrapper(jest.fn().mockResolvedValue({ data: [], meta: { total: 1 } }));

        expect(wrapper.get('.next-page').isVisible()).toBe(true);
    });

    it('reloads the current inbox page and filters from the table', async () => {
        const { wrapper, route, search } = await createWrapper();
        route.query = { term: 'Transfer', status: 'running', page: '2', limit: '10' };
        await flushPromises();
        search.mockClear();

        await wrapper.get('[aria-label="reload-data"]').trigger('click');

        expect(search).toHaveBeenCalledTimes(1);
        expect(search).toHaveBeenCalledWith({ view: 'todo', limit: 10, offset: 10, status: 'running', term: 'Transfer' });
    });

    it('shows a load error with retry instead of presenting failure as an empty inbox', async () => {
        const search = jest
            .fn()
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValueOnce({ data: [], meta: { total: 0 } });
        const { wrapper } = await createWrapper(search);

        expect(wrapper.find('[role="alert"]').exists()).toBe(true);
        expect(wrapper.find('.empty').exists()).toBe(false);
        await wrapper.find('[role="alert"] button').trigger('click');
        await flushPromises();
        expect(wrapper.find('[role="alert"]').exists()).toBe(false);
        expect(wrapper.find('.empty').exists()).toBe(true);
    });

    it('discards a slower response from the previous inbox', async () => {
        let resolveFirst!: (page: ApprovalPage) => void;
        const first = new Promise<ApprovalPage>((resolve) => {
            resolveFirst = resolve;
        });
        const search = jest
            .fn()
            .mockReturnValueOnce(first)
            .mockResolvedValueOnce({ data: [{ ...request, id: 'new', title: 'Latest inbox' }], meta: { total: 1 } });
        const { wrapper } = await createWrapper(search);
        await wrapper.setProps({ view: 'started' });
        await flushPromises();
        resolveFirst({ data: [{ ...request, title: 'Stale inbox' }], meta: { total: 1 } });
        await flushPromises();

        expect(wrapper.text()).toContain('Latest inbox');
        expect(wrapper.text()).not.toContain('Stale inbox');
    });

    it('keeps the table on the requested page during a delayed reload', async () => {
        let resolvePage!: (page: ApprovalPage) => void;
        const search = jest
            .fn()
            .mockResolvedValueOnce({ data: [request], meta: { total: 75 } })
            .mockReturnValueOnce(
                new Promise<ApprovalPage>((resolve) => {
                    resolvePage = resolve;
                }),
            );
        const { wrapper, route } = await createWrapper(search);
        route.query = { page: '2' };
        await flushPromises();
        resolvePage({ data: [request], meta: { total: 75 } });
        await flushPromises();

        expect(wrapper.get('.table-page').text()).toBe('2');
    });

    it('keeps filters in the URL while paging and returns to the first page after filtering', async () => {
        const { wrapper, route, push } = await createWrapper(
            jest.fn().mockResolvedValue({ data: [request], meta: { total: 75 } }),
        );
        route.query = { page: '2', limit: '25', status: 'running' };
        await flushPromises();
        await wrapper.get('.next-page').trigger('click');
        expect(push).toHaveBeenLastCalledWith({
            name: 'sw.approval.flow.todo',
            query: { page: '3', limit: '25', status: 'running' },
        });
        await wrapper.get('button[aria-expanded="false"]').trigger('click');
        await wrapper.get('button[data-label="sw-approval-flow.status.suspended"]').trigger('click');
        expect(wrapper.find('.status-option').exists()).toBe(false);
        expect(push).toHaveBeenLastCalledWith({
            name: 'sw.approval.flow.todo',
            query: { limit: '25', status: 'suspended' },
        });
    });
});
