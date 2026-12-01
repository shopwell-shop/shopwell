/**
 * @sw-package discovery
 */

import SnippetApiService from 'src/core/service/api/snippet.api.service';
import createLoginService from 'src/core/service/login.service';
import createHTTPClient from 'src/core/factory/http.factory';
import LocaleFactory from 'src/core/factory/locale.factory';
import MockAdapter from 'axios-mock-adapter';

function createSnippetApiService() {
    const context = Shopwell.Context?.api || {};
    const client = createHTTPClient(context);
    const clientMock = new MockAdapter(client);
    const loginService = createLoginService(client, context);
    const snippetApiService = new SnippetApiService(client, loginService);
    return { snippetApiService, clientMock };
}

describe('core/service/api/snippet.api.service.ts', () => {
    beforeEach(() => {
        // Clear the locale registry before each test
        const registry = LocaleFactory.getLocaleRegistry();
        registry.clear();

        // Reset Shopwell.Snippet mock
        Object.defineProperty(Shopwell, 'Snippet', {
            value: undefined,
            writable: true,
            configurable: true,
        });
    });

    it('should be registered correctly', () => {
        const { snippetApiService } = createSnippetApiService();

        expect(snippetApiService).toBeInstanceOf(SnippetApiService);
        expect(snippetApiService.name).toBe('snippetService');
    });

    describe('getSnippets', () => {
        /**
         * Plugin translations added via Locale.extend were overwritten when snippets finished loading.
         * @regression
         * @see https://github.com/shopware/shopware/issues/13848
         */
        it('should load snippets and add them to locale registry', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            // Register a locale first
            LocaleFactory.register('en-GB', {
                existing: 'value',
            });

            // Verify initial state before loading snippets
            const registryBefore = LocaleFactory.getLocaleRegistry();
            const messagesBefore = registryBefore.get('en-GB');
            expect(messagesBefore).toEqual({
                existing: 'value',
            });
            expect(messagesBefore).not.toHaveProperty('loaded');

            clientMock.onGet('/_admin/snippets?locale=en-GB').reply(200, {
                'en-GB': {
                    loaded: {
                        snippet: 'Loaded snippet',
                    },
                },
            });

            await snippetApiService.getSnippets(LocaleFactory, 'en-GB');

            const registry = LocaleFactory.getLocaleRegistry();
            const messages = registry.get('en-GB');

            expect(messages).toEqual({
                existing: 'value',
                loaded: {
                    snippet: 'Loaded snippet',
                },
            });
        });

        it('should register new locale if it does not exist', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            // Verify zh-CN locale does not exist before getSnippets
            const registryBefore = LocaleFactory.getLocaleRegistry();
            expect(registryBefore.has('zh-CN')).toBe(false);

            clientMock.onGet('/_admin/snippets?locale=zh-CN').reply(200, {
                'zh-CN': {
                    test: {
                        key: '测试值',
                    },
                },
            });

            await snippetApiService.getSnippets(LocaleFactory, 'zh-CN');

            // Verify zh-CN locale exists after getSnippets
            const registry = LocaleFactory.getLocaleRegistry();
            expect(registry.has('zh-CN')).toBe(true);

            const messages = registry.get('zh-CN');
            expect(messages).toEqual({
                test: {
                    key: '测试值',
                },
            });
        });

        it('should call setLocaleMessage when registering new locale with Shopwell.Snippet instantiated', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            const setLocaleMessageMock = jest.fn();
            Object.defineProperty(Shopwell, 'Snippet', {
                value: {
                    setLocaleMessage: setLocaleMessageMock,
                },
                writable: true,
                configurable: true,
            });

            // Verify zh-CN locale does not exist before getSnippets
            const registryBefore = LocaleFactory.getLocaleRegistry();
            expect(registryBefore.has('zh-CN')).toBe(false);

            clientMock.onGet('/_admin/snippets?locale=zh-CN').reply(200, {
                'zh-CN': {
                    test: {
                        key: '测试值',
                    },
                },
            });

            await snippetApiService.getSnippets(LocaleFactory, 'zh-CN');

            // Should be called 2 times: service calls it twice
            expect(setLocaleMessageMock).toHaveBeenCalledTimes(2);

            // Verify empty message is called before full messages (reactivity pattern)
            expect(setLocaleMessageMock).toHaveBeenNthCalledWith(1, 'zh-CN', {});
            expect(setLocaleMessageMock).toHaveBeenNthCalledWith(2, 'zh-CN', {
                test: {
                    key: '测试值',
                },
            });
        });

        it('should not call setLocaleMessage when Shopwell.Snippet is not instantiated', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            LocaleFactory.register('en-GB', {});

            clientMock.onGet('/_admin/snippets?locale=en-GB').reply(200, {
                'en-GB': {
                    test: 'value',
                },
            });

            // Should not throw an error
            await expect(snippetApiService.getSnippets(LocaleFactory, 'en-GB')).resolves.not.toThrow();
        });

        /**
         * Loaded snippets were not pushed to i18n, so the view did not update.
         * @regression
         * @see https://github.com/shopware/shopware/issues/13848
         */
        it('should call setLocaleMessage when Shopwell.Snippet is instantiated', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            LocaleFactory.register('en-GB', {
                existing: 'value',
            });

            const setLocaleMessageMock = jest.fn();
            Object.defineProperty(Shopwell, 'Snippet', {
                value: {
                    setLocaleMessage: setLocaleMessageMock,
                },
                writable: true,
                configurable: true,
            });

            // Verify mock hasn't been called yet
            expect(setLocaleMessageMock).toHaveBeenCalledTimes(0);

            clientMock.onGet('/_admin/snippets?locale=en-GB').reply(200, {
                'en-GB': {
                    loaded: {
                        snippet: 'Loaded snippet',
                    },
                },
            });

            await snippetApiService.getSnippets(LocaleFactory, 'en-GB');

            // Should be called 2 times: extend() calls it twice
            expect(setLocaleMessageMock).toHaveBeenCalledTimes(2);

            // Verify empty message is called before full messages (reactivity pattern)
            expect(setLocaleMessageMock).toHaveBeenNthCalledWith(1, 'en-GB', {});
            expect(setLocaleMessageMock).toHaveBeenNthCalledWith(2, 'en-GB', {
                existing: 'value',
                loaded: {
                    snippet: 'Loaded snippet',
                },
            });
        });

        /**
         * Snippet updates did not trigger a view refresh, leaving placeholders shown.
         * @regression
         * @see https://github.com/shopware/shopware/issues/13848
         */
        it('should set empty messages first to trigger reactivity update', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            LocaleFactory.register('en-GB', {
                base: 'value',
            });

            const callOrder: Array<{ locale: string; messages: object }> = [];
            const setLocaleMessageMock = jest.fn((locale: string, messages: object) => {
                callOrder.push({ locale, messages });
            });

            Object.defineProperty(Shopwell, 'Snippet', {
                value: {
                    setLocaleMessage: setLocaleMessageMock,
                },
                writable: true,
                configurable: true,
            });

            // Verify callOrder is empty before action
            expect(callOrder).toHaveLength(0);

            clientMock.onGet('/_admin/snippets?locale=en-GB').reply(200, {
                'en-GB': {
                    api: {
                        snippet: 'API snippet',
                    },
                },
            });

            await snippetApiService.getSnippets(LocaleFactory, 'en-GB');

            // Verify the order of calls - should have 2 calls
            expect(callOrder).toHaveLength(2);

            // Verify that empty messages are set before full messages (reactivity pattern)
            expect(callOrder[0].messages).toEqual({});
            expect(callOrder[1].messages).toEqual({
                base: 'value',
                api: {
                    snippet: 'API snippet',
                },
            });
        });

        it('should handle multiple locales in response', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            LocaleFactory.register('en-GB', {});
            LocaleFactory.register('zh-CN', {});

            // Verify both locales are registered but empty before action
            const registryBefore = LocaleFactory.getLocaleRegistry();
            expect(registryBefore.has('en-GB')).toBe(true);
            expect(registryBefore.has('zh-CN')).toBe(true);
            expect(registryBefore.get('en-GB')).toEqual({});
            expect(registryBefore.get('zh-CN')).toEqual({});

            const setLocaleMessageMock = jest.fn();
            Object.defineProperty(Shopwell, 'Snippet', {
                value: {
                    setLocaleMessage: setLocaleMessageMock,
                },
                writable: true,
                configurable: true,
            });

            clientMock.onGet('/_admin/snippets?locale=en-GB').reply(200, {
                'en-GB': {
                    english: 'English text',
                },
                'zh-CN': {
                    chinese: '中文文本',
                },
            });

            await snippetApiService.getSnippets(LocaleFactory, 'en-GB');

            // Should be called 4 times total (2 calls per locale)
            expect(setLocaleMessageMock).toHaveBeenCalledTimes(4);

            // Verify both locales are updated with empty first, then full messages
            expect(setLocaleMessageMock).toHaveBeenCalledWith('en-GB', {});
            expect(setLocaleMessageMock).toHaveBeenCalledWith('en-GB', {
                english: 'English text',
            });
            expect(setLocaleMessageMock).toHaveBeenCalledWith('zh-CN', {});
            expect(setLocaleMessageMock).toHaveBeenCalledWith('zh-CN', {
                chinese: '中文文本',
            });
        });

        it('should use last known locale when no code is provided', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            // Mock getBrowserLanguage to return 'en-GB'
            LocaleFactory.register('en-GB', {});

            // Mock to capture the requested URL
            let requestedUrl = '';
            clientMock.onGet(/\/_admin\/snippets\?locale=.*/).reply((config) => {
                requestedUrl = config.url || '';
                return [
                    200,
                    {
                        'en-GB': {
                            test: 'value',
                        },
                    },
                ];
            });

            await snippetApiService.getSnippets(LocaleFactory);

            // Should use getLastKnownLocale which returns 'en-GB' in this case
            expect(requestedUrl).toMatch(/locale=en-GB/);
        });

        it('should handle optional chaining for setLocaleMessage', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            LocaleFactory.register('en-GB', {});

            // Mock Shopwell.Snippet but without setLocaleMessage
            Object.defineProperty(Shopwell, 'Snippet', {
                value: {},
                writable: true,
                configurable: true,
            });

            clientMock.onGet('/_admin/snippets?locale=en-GB').reply(200, {
                'en-GB': {
                    test: 'value',
                },
            });

            // Should not throw an error
            await expect(snippetApiService.getSnippets(LocaleFactory, 'en-GB')).resolves.not.toThrow();
        });

        /**
         * Plugin translations added via Locale.extend were overwritten when snippets finished loading.
         * @regression
         * @see https://github.com/shopware/shopware/issues/13848
         */
        it('should properly merge snippets with existing locale messages', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            LocaleFactory.register('en-GB', {
                module: {
                    existing: 'existing value',
                },
            });

            // Verify initial state before loading snippets
            const registryBefore = LocaleFactory.getLocaleRegistry();
            const messagesBefore = registryBefore.get('en-GB');
            expect(messagesBefore).toEqual({
                module: {
                    existing: 'existing value',
                },
            });
            expect(messagesBefore).not.toHaveProperty('newModule');

            clientMock.onGet('/_admin/snippets?locale=en-GB').reply(200, {
                'en-GB': {
                    module: {
                        loaded: 'loaded value',
                    },
                    newModule: {
                        key: 'value',
                    },
                },
            });

            await snippetApiService.getSnippets(LocaleFactory, 'en-GB');

            const registry = LocaleFactory.getLocaleRegistry();
            const messages = registry.get('en-GB');

            expect(messages).toEqual({
                module: {
                    existing: 'existing value',
                    loaded: 'loaded value',
                },
                newModule: {
                    key: 'value',
                },
            });
        });
    });

    describe('getFilter', () => {
        it('should get filter correctly', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            clientMock.onGet('/_action/snippet/filter').reply(200, {
                total: 2,
                data: ['filter1', 'filter2'],
            });

            const result = await snippetApiService.getFilter();

            expect(result).toEqual({
                total: 2,
                data: ['filter1', 'filter2'],
            });
        });
    });

    describe('getLocales', () => {
        it('should get locales correctly', async () => {
            const { snippetApiService, clientMock } = createSnippetApiService();

            clientMock.onGet('/_admin/locales').reply(200, {
                'lang-id-1': 'en-GB',
                'lang-id-2': 'zh-CN',
                'lang-id-3': 'fr-FR',
            });

            const result = await snippetApiService.getLocales();

            expect(result).toEqual({
                'lang-id-1': 'en-GB',
                'lang-id-2': 'zh-CN',
                'lang-id-3': 'fr-FR',
            });
        });
    });
});
