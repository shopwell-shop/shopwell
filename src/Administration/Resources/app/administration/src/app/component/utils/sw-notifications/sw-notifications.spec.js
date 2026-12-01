/**
 * @sw-package framework
 */

import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

describe('src/app/component/utils/sw-notifications', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
    });

    it('shows each notification once while the center is open and keeps toast-only actions available', async () => {
        const wrapper = mount(await wrapTestComponent('sw-notifications', { sync: true }), {
            global: { stubs: { 'mt-banner': { template: '<div><slot /></div>' }, 'mt-button': true } },
        });
        const store = Shopwell.Store.get('notification');
        store.createNotification({ message: 'Existing warning', autoClose: false });
        await flushPromises();
        expect(wrapper.findAll('.sw-notifications__message')).toHaveLength(1);

        store.isCenterOpen = true;
        store.createNotification({ message: 'New warning', autoClose: false });
        store.createNotification({ message: 'Saved', variant: 'positive', autoClose: false });
        store.createGrowlNotification({ message: 'Standalone reminder', autoClose: false });
        store.createNotification({
            message: 'Retry needed',
            actions: [{ label: 'Retry', method: jest.fn() }],
            autoClose: false,
        });

        await flushPromises();
        expect(wrapper.findAll('.sw-notifications__message').map((message) => message.text())).toEqual([
            'Saved',
            'Standalone reminder',
            'Retry needed',
        ]);

        store.isCenterOpen = false;
        await flushPromises();
        expect(wrapper.findAll('.sw-notifications__message')).toHaveLength(5);
    });

    /**
     * Notification titles showed raw snippet keys.
     * @regression
     * @see https://github.com/shopware/shopware/pull/14808
     */
    it('should translate title when it is a translation key', async () => {
        const wrapper = mount(await wrapTestComponent('sw-notifications', { sync: true }), {
            global: {
                stubs: {
                    'mt-banner': {
                        template: '<div class="mt-banner"><slot /></div>',
                        props: [
                            'title',
                            'variant',
                            'closable',
                            'notificationIndex',
                        ],
                    },
                    'mt-button': true,
                },
                mocks: {
                    $te: () => true,
                    $t: (key) => `Translated: ${key}`,
                    $sanitize: (value) => value,
                },
            },
        });

        const store = Shopwell.Store.get('notification');
        store.growlNotifications = {
            'test-uuid': {
                uuid: 'test-uuid',
                title: 'global.default.error',
                message: 'Test Message',
                variant: 'error',
                actions: [],
            },
        };

        await flushPromises();

        expect(wrapper.findComponent('.mt-banner').props('title')).toBe('Translated: global.default.error');
    });

    /**
     * App notifications without a title crashed the growl banner rendering.
     * @regression
     * @see https://github.com/shopware/shopware/issues/16836
     */
    it('should not translate missing notification titles', async () => {
        const wrapper = mount(await wrapTestComponent('sw-notifications', { sync: true }), {
            global: {
                stubs: {
                    'mt-banner': {
                        template: '<div class="mt-banner"><slot /></div>',
                        props: [
                            'title',
                            'variant',
                            'closable',
                            'notificationIndex',
                        ],
                    },
                    'mt-button': true,
                },
                mocks: {
                    $t: (key) => {
                        if (key === undefined) {
                            throw new Error('Missing translation key');
                        }

                        return `Translated: ${key}`;
                    },
                    $sanitize: (value) => value,
                },
            },
        });

        const store = Shopwell.Store.get('notification');
        store.growlNotifications = {
            'test-uuid': {
                uuid: 'test-uuid',
                message: 'Test Message',
                variant: 'info',
                actions: [],
            },
        };

        await flushPromises();

        expect(wrapper.findComponent('.mt-banner').props('title')).toBe('');
    });
});
