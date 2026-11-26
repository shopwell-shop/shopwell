/* eslint-disable sw-test-rules/test-file-max-lines-warning */

/**
 * @sw-package framework
 */
import { mount } from '@vue/test-utils';

async function createWrapper(
    privileges = [
        'store.viewer',
        'user.viewer',
        'foo.viewer',
        'snippet.viewer',
        'store.viewer',
        'listing.viewer',
        'shipping.viewer',
    ],
) {
    Shopwell.Store.get('adminMenuConfig').allowUnmanaged = true;
    const settingsItemsMock = [
        {
            group: 'system',
            to: 'sw.settings.store.index',
            icon: 'regular-laptop',
            id: 'sw-settings-store',
            name: 'settings-store',
            label: 'Storefront',
            privilege: 'store.viewer',
        },
        {
            group: 'system',
            to: 'sw.settings.user.list',
            icon: 'regular-user',
            id: 'sw-settings-user',
            name: 'settings-user',
            label: 'Users & Permissions',
            privilege: 'user.viewer',
        },
        {
            group: 'system',
            to: 'sw.settings.foo.list',
            icon: 'regular-user',
            id: 'sw-settings-foo',
            name: 'settings-foo',
            label: "User's Foo & Bar",
            privilege: 'foo.viewer',
        },
        {
            group: 'shop',
            to: 'sw.settings.snippet.index',
            icon: 'regular-globe',
            id: 'sw-settings-snippet',
            name: 'settings-snippet',
            label: 'Snippets',
            privilege: 'snippet.viewer',
        },
        {
            group: 'shop',
            to: 'sw.settings.listing.index',
            icon: 'regular-products',
            id: 'sw-settings-listing',
            name: 'settings-listing',
            label: 'Listings',
            privilege: 'listing.viewer',
        },
        {
            group: 'shop',
            to: 'sw.settings.shipping.index',
            icon: 'regular-truck',
            id: 'sw-settings-shipping',
            name: 'settings-shipping',
            label: 'Shipping',
            privilege: 'shipping.viewer',
        },
        {
            group: 'plugins',
            to: {
                name: 'sw.extension.sdk.index',
                params: {
                    id: Shopwell.Utils.createId(),
                },
            },
            icon: 'regular-books',
            id: 'sw-extension-books',
            name: 'settings-app-book',
            label: {
                translated: true,
                label: 'extension-sdk',
            },
        },
        {
            group: 'plugins',
            to: {
                name: 'sw.extension.sdk.index',
                params: {
                    id: Shopwell.Utils.createId(),
                },
            },
            icon: 'regular-books',
            id: 'sw-extension-briefcase',
            name: 'settings-app-briefcase',
            label: {
                translated: false,
                label: 'general.no',
            },
        },
    ];

    settingsItemsMock.forEach((settingsItem) => {
        Shopwell.Store.get('settingsItems').addItem(settingsItem);
    });

    return mount(
        await wrapTestComponent('sw-settings-index', {
            sync: true,
        }),
        {
            global: {
                mocks: {
                    $t: (path) => {
                        if (typeof path !== 'string') {
                            return `${path}`;
                        }
                        return path;
                    },
                },
                stubs: {
                    'sw-page': {
                        template: '<div><slot name="content"></slot></div>',
                    },
                    'sw-card-view': {
                        template: '<div class="sw-card-view"><slot></slot></div>',
                    },
                    'sw-tabs': await wrapTestComponent('sw-tabs'),
                    'sw-tabs-deprecated': await wrapTestComponent('sw-tabs-deprecated', { sync: true }),
                    'sw-tabs-item': await wrapTestComponent('sw-tabs-item'),
                    'sw-settings-item': await wrapTestComponent('sw-settings-item'),
                    'mt-search': {
                        template:
                            '<input class="mt-search" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
                        props: ['modelValue', 'size'],
                        emits: ['update:modelValue'],
                    },
                    'sw-highlight-text': await wrapTestComponent('sw-highlight-text'),
                    'router-link': {
                        template: '<a><slot></slot></a>',
                    },
                    'sw-extension-component-section': true,
                },
                provide: {
                    acl: {
                        can: (key) => {
                            if (!key) return true;

                            return privileges.includes(key);
                        },
                    },
                },
            },
        },
    );
}

describe('module/sw-settings/page/sw-settings-index', () => {
    beforeEach(async () => {
        Shopwell.Store.get('settingsItems').settingsGroups = {};
        Shopwell.Store.get('adminMenuConfig').$reset();
        jest.spyOn(Shopwell.Store.get('adminMenuConfig'), 'loadVisibleTree').mockResolvedValue();
        jest.spyOn(Shopwell.Service('userConfigService'), 'search').mockResolvedValue({ data: {} });
        jest.spyOn(Shopwell.Service('userConfigService'), 'upsert').mockResolvedValue();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('renders one configured section for managed and additional module settings', async () => {
        const wrapper = await createWrapper();
        const menu = Shopwell.Store.get('adminMenuConfig');
        menu.visibleTree = [
            {
                id: 'settings',
                internalKey: 'sw-settings',
                children: [
                    {
                        id: 'configured-system',
                        type: 'group',
                        groupName: 'system',
                        title: 'Configured tools',
                        privilege: 'user.viewer',
                        children: [{ id: 'configured-user', internalKey: 'sw-settings-user' }],
                    },
                ],
            },
        ];
        menu.managedKeys = ['sw-settings-user'];
        await flushPromises();

        expect(wrapper.findAll('.sw-settings__content-group-title').map((heading) => heading.text())).toContain(
            'Configured tools',
        );
        expect(wrapper.find('#sw-settings__content-group-system').exists()).toBe(false);
        expect(wrapper.find('#sw-settings__content-group-configured-system').findAll('.sw-settings-item')).toHaveLength(3);

        await wrapper.find('.mt-search').setValue('Configured tools');
        await flushPromises();
        expect(wrapper.findAll('.sw-settings__content-group')).toHaveLength(1);
        expect(wrapper.findAll('.sw-settings-item')).toHaveLength(3);

        menu.visibleTree[0].children[0].privilege = 'restricted.viewer';
        await flushPromises();
        expect(wrapper.findAll('.sw-settings-item')).toHaveLength(0);
        wrapper.unmount();
        menu.$reset();
    });

    it('should contain any settings items', async () => {
        const wrapper = await createWrapper();
        expect(wrapper.vm.settingsGroups).not.toEqual({});
    });

    it('should return settings items alphabetically sorted', async () => {
        const wrapper = await createWrapper();
        const settingsGroups = Object.entries(wrapper.vm.settingsGroups);

        settingsGroups.forEach(([, settingsItems]) => {
            settingsItems.forEach((settingsItem, index) => {
                let elementsSorted = true;

                if (index < settingsItems.length - 1 && typeof settingsItems[index].label === 'string') {
                    elementsSorted = settingsItems[index].label.localeCompare(settingsItems[index + 1].label) === -1;
                }

                expect(elementsSorted).toBe(true);
            });
        });
    });

    it('should render settings items in alphabetical order', async () => {
        const wrapper = await createWrapper();
        await flushPromises();
        const settingsGroups = Object.entries(wrapper.vm.settingsGroups);

        settingsGroups.forEach(([settingsGroup, settingsItems]) => {
            const settingsGroupWrapper = wrapper.find(`#sw-settings__content-group-${settingsGroup}`);
            const settingsItemsWrappers = settingsGroupWrapper.findAll('.sw-settings-item');

            // check, that all settings items were rendered
            expect(settingsItemsWrappers).toHaveLength(settingsItems.length);

            // check, that settings items were rendered in alphabetical order
            settingsItemsWrappers.forEach((settingsItemsWrapper, index) => {
                expect(settingsItemsWrapper.attributes().id).toEqual(settingsItems[index].id);
            });
        });
    });

    it('should render settings items in alphabetical order with updated items', async () => {
        const settingsItemToAdd = {
            group: 'shop',
            to: 'sw.bar.index',
            icon: 'regular-storefront',
            id: 'sw-settings-bar',
            name: 'settings-bar',
            label: 'b',
        };

        Shopwell.Store.get('settingsItems').addItem(settingsItemToAdd);

        const wrapper = await createWrapper();
        await flushPromises();
        const settingsGroups = Object.entries(wrapper.vm.settingsGroups);

        settingsGroups.forEach(([settingsGroup, settingsItems]) => {
            const settingsGroupWrapper = wrapper.find(`#sw-settings__content-group-${settingsGroup}`);
            const settingsItemsWrappers = settingsGroupWrapper.findAll('.sw-settings-item');

            expect(settingsItemsWrappers).toHaveLength(settingsItems.length);

            settingsItemsWrappers.forEach((settingsItemsWrapper, index) => {
                expect(settingsItemsWrapper.attributes().id).toEqual(settingsItems[index].id);
            });
        });
    });

    it('should add the setting to the settingsGroups in store', async () => {
        const settingsItemToAdd = {
            group: 'shop',
            to: 'sw.bar.index',
            icon: 'regular-storefront',
            id: 'sw-settings-bar',
            name: 'settings-bar',
            label: 'b',
        };

        Shopwell.Store.get('settingsItems').addItem(settingsItemToAdd);

        const wrapper = await createWrapper();

        const settingsGroups = wrapper.vm.settingsGroups.shop;
        const barSetting = settingsGroups.find((setting) => setting.id === 'sw-settings-bar');

        expect(barSetting).toBeDefined();
    });

    it('should show the setting with the privileges', async () => {
        const settingsItemToAdd = {
            privilege: 'system.foo_bar',
            group: 'shop',
            to: 'sw.bar.index',
            icon: 'regular-storefront',
            id: 'sw-settings-bar',
            name: 'settings-bar',
            label: 'b',
        };

        Shopwell.Store.get('settingsItems').addItem(settingsItemToAdd);

        const wrapper = await createWrapper('system.foo_bar');

        const settingsGroups = wrapper.vm.settingsGroups.shop;
        const barSetting = settingsGroups.find((setting) => setting.id === 'sw-settings-bar');

        expect(barSetting).toBeDefined();
    });

    it('should not show the setting with the privileges', async () => {
        const settingsItemToAdd = {
            privilege: 'system.foo_bar',
            group: 'shop',
            to: 'sw.bar.index',
            icon: 'regular-storefront',
            id: 'sw-settings-bar',
            name: 'settings-bar',
            label: 'b',
        };

        Shopwell.Store.get('settingsItems').addItem(settingsItemToAdd);

        const wrapper = await createWrapper();

        const settingsGroups = wrapper.vm.settingsGroups.shop;
        const barSetting = settingsGroups.find((setting) => setting.id === 'sw-settings-bar');

        expect(barSetting).toBeUndefined();
    });

    it('should correctly resolve dynamic group functions and add the item', async () => {
        const settingsItemToAdd = {
            group: () => 'dynamicGroup',
            to: 'sw.dynamic.index',
            icon: 'regular-storefront',
            id: 'sw-dynamic-setting',
            name: 'settings-dynamic',
            label: 'Dynamic Setting',
        };

        Shopwell.Store.get('settingsItems').addItem(settingsItemToAdd);

        const wrapper = await createWrapper();
        await flushPromises();

        const dynamicGroup = wrapper.vm.settingsGroups.dynamicGroup;
        expect(dynamicGroup).toBeDefined();
        expect(dynamicGroup).toHaveLength(1);
        expect(dynamicGroup[0]).toEqual(settingsItemToAdd);
    });

    it('should display settings items based on user privileges', async () => {
        const settingsItemToAdd = {
            privilege: 'system.foo_bar',
            group: 'shop',
            to: 'sw.bar.index',
            icon: 'regular-storefront',
            id: 'sw-settings-bar',
            name: 'settings-bar',
            label: 'Bar Setting',
        };

        Shopwell.Store.get('settingsItems').addItem(settingsItemToAdd);

        const wrapper = await createWrapper(['system.foo_bar']);
        const shopGroup = wrapper.vm.settingsGroups.shop;

        const barSetting = shopGroup.find((setting) => setting.id === 'sw-settings-bar');
        expect(barSetting).toBeDefined();
    });

    it('renders settings without a rename notice', async () => {
        const wrapper = await createWrapper();

        expect(wrapper.find('.sw-settings__content-change-notices').exists()).toBe(false);
    });

    describe('search functionality', () => {
        it('should filter items based on search term (term is part of label, case insensitive, white space around)', async () => {
            const wrapper = await createWrapper();
            wrapper.vm.searchQuery = '  uSeR  ';
            await flushPromises();

            const settingsGroups = Object.entries(wrapper.vm.settingsGroups);

            expect(settingsGroups).toHaveLength(1);
            const [groupName, settingsItems] = settingsGroups[0];
            expect(groupName).toBe('system');
            expect(settingsItems).toStrictEqual([
                {
                    group: 'system',
                    to: 'sw.settings.foo.list',
                    icon: 'regular-user',
                    id: 'sw-settings-foo',
                    name: 'settings-foo',
                    label: "User's Foo & Bar",
                    privilege: 'foo.viewer',
                },
                {
                    group: 'system',
                    to: 'sw.settings.user.list',
                    icon: 'regular-user',
                    id: 'sw-settings-user',
                    name: 'settings-user',
                    label: 'Users & Permissions',
                    privilege: 'user.viewer',
                },
            ]);
        });

        it('should filter items based on search term (label is part of term)', async () => {
            // Item 'Snippets' is expected to be found with search term 'Snippets and more'
            const wrapper = await createWrapper();
            wrapper.vm.searchQuery = 'Snippets and more';
            await flushPromises();

            const settingsGroups = Object.entries(wrapper.vm.settingsGroups);

            expect(settingsGroups).toHaveLength(1);
            const [groupName, settingsItems] = settingsGroups[0];
            expect(groupName).toBe('shop');
            expect(settingsItems).toStrictEqual([
                {
                    group: 'shop',
                    to: 'sw.settings.snippet.index',
                    icon: 'regular-globe',
                    id: 'sw-settings-snippet',
                    name: 'settings-snippet',
                    label: 'Snippets',
                    privilege: 'snippet.viewer',
                },
            ]);
        });

        it('should show empty state when no settings items are available due to search filtering', async () => {
            const wrapper = await createWrapper();
            wrapper.vm.searchQuery = 'non-existing';
            await flushPromises();

            const settingsGroups = Object.entries(wrapper.vm.settingsGroups);

            expect(settingsGroups).toHaveLength(0);

            const emptyState = wrapper.findComponent({ name: 'mt-empty-state' });
            expect(emptyState.exists()).toBe(true);
        });
    });

    describe('new badge', () => {
        const originalConfig = { ...Shopwell.Context.app.config };

        beforeEach(() => {
            Shopwell.Store.get('whatsNew').$reset();
            Shopwell.Context.app.config.version = '6.7.17.0';
            Shopwell.Context.app.config.versionHistory = undefined;
            Shopwell.Store.get('settingsItems').addItem({
                group: 'shop',
                to: 'sw.settings.new.index',
                icon: 'regular-cog',
                id: 'sw-settings-new',
                name: 'settings-new',
                label: 'New setting',
                since: '6.7.17.0',
            });
        });

        afterEach(() => {
            Shopwell.Context.app.config.version = originalConfig.version;
            Shopwell.Context.app.config.versionHistory = originalConfig.versionHistory;
        });

        it('shows the new badge next to the new settings item once the version history arrived and remembers that the user saw it', async () => {
            const wrapper = await createWrapper();
            await flushPromises();

            expect(wrapper.find('.sw-settings-item__new-badge').exists()).toBe(false);
            expect(Shopwell.Service('userConfigService').upsert).not.toHaveBeenCalled();

            Shopwell.Context.app.config.versionHistory = [
                { version: '6.7.16.0', recordedAt: new Date(Date.now() - 86400000 * 60).toISOString(), type: 'install' },
                { version: '6.7.17.0', recordedAt: new Date().toISOString(), type: 'update' },
            ];
            await flushPromises();

            expect(wrapper.findAll('.sw-settings-item__new-badge')).toHaveLength(1);
            expect(wrapper.find('#sw-settings-new .sw-settings-item__new-badge').exists()).toBe(true);
            expect(Shopwell.Service('userConfigService').upsert).toHaveBeenCalledWith({
                'core.whatsNew': {
                    'settings.settings-new': {
                        since: '6.7.17.0',
                        seenAt: expect.any(Number),
                    },
                },
            });
        });

        it.each([
            ['visible', true],
            ['hidden', false],
            ['restricted group', false],
            ['restricted item', false],
        ])('uses the configured settings identity for a %s new item', async (scenario, visible) => {
            const wrapper = await createWrapper();
            const menu = Shopwell.Store.get('adminMenuConfig');
            menu.managedKeys = ['sw-settings-new'];
            menu.visibleTree = [
                {
                    id: 'settings',
                    internalKey: 'sw-settings',
                    children: [
                        {
                            id: 'configured-shop',
                            type: 'group',
                            groupName: 'shop',
                            privilege: scenario === 'restricted group' ? 'restricted.viewer' : undefined,
                            children:
                                scenario === 'hidden'
                                    ? []
                                    : [
                                          {
                                              id: 'configured-new',
                                              internalKey: 'sw-settings-new',
                                              privilege: scenario === 'restricted item' ? 'restricted.viewer' : undefined,
                                          },
                                      ],
                        },
                    ],
                },
            ];
            Shopwell.Context.app.config.versionHistory = [
                { version: '6.7.16.0', recordedAt: new Date(Date.now() - 86400000 * 60).toISOString(), type: 'install' },
                { version: '6.7.17.0', recordedAt: new Date().toISOString(), type: 'update' },
            ];
            await flushPromises();

            expect(wrapper.find('#configured-new .sw-settings-item__new-badge').exists()).toBe(visible);
            const configuredBadgeUpdate = {
                'core.whatsNew': {
                    'settings.configured-new': { since: '6.7.17.0', seenAt: expect.any(Number) },
                },
            };
            const expectedCalls = visible ? [[configuredBadgeUpdate]] : [];
            expect(Shopwell.Service('userConfigService').upsert.mock.calls).toEqual(expectedCalls);
            wrapper.unmount();
        });

        it('does not mark badges as seen again while the user searches', async () => {
            Shopwell.Context.app.config.versionHistory = [
                { version: '6.7.16.0', recordedAt: new Date(Date.now() - 86400000 * 60).toISOString(), type: 'install' },
                { version: '6.7.17.0', recordedAt: new Date().toISOString(), type: 'update' },
            ];
            const markSeenSpy = jest.spyOn(Shopwell.Store.get('whatsNew'), 'markSeen');
            const wrapper = await createWrapper();
            await flushPromises();
            const markSeenCalls = markSeenSpy.mock.calls.length;

            await wrapper.find('input.sw-settings__content-header-search').setValue('New');
            await flushPromises();
            await wrapper.find('input.sw-settings__content-header-search').setValue('New set');
            await flushPromises();

            expect(markSeenSpy).toHaveBeenCalledTimes(markSeenCalls);
            expect(wrapper.find('#sw-settings-new .sw-settings-item__new-badge').exists()).toBe(true);
        });
    });
});
