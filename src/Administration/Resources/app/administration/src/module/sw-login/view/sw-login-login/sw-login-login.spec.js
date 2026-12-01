/**
 * @sw-package framework
 */

import { mount } from '@vue/test-utils';
import useSystem from '../../../../app/composables/use-system';

const originalNavigatorLanguage = navigator.language;
const originalNavigatorLanguages = navigator.languages;

async function createWrapper(
    loginSuccessfull,
    useDefault = true,
    ssoUrl = 'https://sso.test',
    loginError = null,
    configFails = false,
    { oauth2Channels = [], $te = () => true, navigateTo, slots = {} } = {},
) {
    const component = await wrapTestComponent('sw-login-login', { sync: true });
    const loginComponent = navigateTo
        ? { ...component, methods: { ...component.methods, _navigateTo: navigateTo } }
        : component;
    const wrapper = mount(loginComponent, {
        slots,
        global: {
            mocks: {
                $t: (...args) => JSON.stringify([...args]),
                $te,
            },
            provide: {
                loginService: {
                    loginByUsername: () => {
                        if (loginSuccessfull) {
                            return Promise.resolve();
                        }

                        return new Promise((resolve, reject) => {
                            const response = loginError ?? {
                                config: {
                                    url: 'test.test.de',
                                },
                                response: {
                                    data: {
                                        errors: {
                                            status: 429,
                                            meta: {
                                                parameters: {
                                                    seconds: 1,
                                                },
                                            },
                                        },
                                    },
                                },
                            };

                            reject(response);
                        });
                    },
                    setRememberMe: (active = true) => {
                        if (!active) {
                            localStorage.removeItem('rememberMe');
                            return;
                        }

                        const duration = new Date();
                        duration.setDate(duration.getDate() + 14);

                        localStorage.setItem('rememberMe', `${+duration}`);
                    },
                    getLoginTemplateConfig: () => {
                        if (configFails) {
                            return Promise.reject(new Error('Failed to load login config'));
                        }

                        return Promise.resolve({ useDefault: useDefault, ssoProviders: [], url: ssoUrl });
                    },
                },
                userService: {},
                licenseViolationService: {},
                oauth2LoginService: {
                    listChannels: () => Promise.resolve(oauth2Channels),
                },
            },
            stubs: {
                'router-view': true,
                'sw-loader': true,
                'sw-text-field': await wrapTestComponent('sw-text-field'),
                'sw-text-field-deprecated': await wrapTestComponent('sw-text-field-deprecated', { sync: true }),
                'sw-contextual-field': await wrapTestComponent('sw-contextual-field'),
                'sw-block-field': await wrapTestComponent('sw-block-field'),
                'router-link': true,
                'sw-checkbox-field': await wrapTestComponent('sw-checkbox-field'),
                'sw-checkbox-field-deprecated': await wrapTestComponent('sw-checkbox-field-deprecated', { sync: true }),
                'sw-base-field': await wrapTestComponent('sw-base-field'),
                'sw-field-error': await wrapTestComponent('sw-field-error'),
                'sw-field-copyable': true,
                'sw-inheritance-switch': true,
                'sw-ai-copilot-badge': true,
                'sw-help-text': true,
            },
        },
    });

    await flushPromises();

    if (!useDefault) {
        return { wrapper };
    }

    const passwordInput = wrapper.findByLabel('["sw-login.index.labelPassword"]');
    const usernameInput = wrapper.get('#sw-field--username');
    const rememberMeCheckbox = wrapper.find('.mt-field--checkbox__container input');

    return { wrapper, passwordInput, usernameInput, rememberMeCheckbox };
}

describe('module/sw-login/view/sw-login-login/sw-login-login.spec.js', () => {
    beforeEach(() => {
        Shopwell.Application.getContainer('factory').locale.setSystemFallbackLocale(null);

        localStorage.removeItem('sw-admin-locale');

        Object.defineProperty(window.navigator, 'language', {
            value: originalNavigatorLanguage,
            configurable: true,
        });
        Object.defineProperty(window.navigator, 'languages', {
            value: originalNavigatorLanguages,
            configurable: true,
        });

        useSystem().locales.value = [];
        useSystem().registerAdminLocale('en-GB');
    });

    afterEach(() => {
        document.cookie = 'oauth2LoginError=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    });

    it('should place the password recovery link beside the remember me checkbox', async () => {
        const { wrapper } = await createWrapper(true, true, '', null, false, {
            slots: {
                'password-recovery': '<a href="#/login/recovery">Forgot password?</a>',
            },
        });

        const options = wrapper.get('.sw-login__options');
        expect(options.find('input[type="checkbox"]').exists()).toBe(true);
        expect(options.get('a').attributes('href')).toBe('#/login/recovery');
    });

    it('should show a warning if the login is rate limited', async () => {
        const { wrapper, usernameInput, passwordInput } = await createWrapper(false);
        jest.useFakeTimers();
        jest.spyOn(global, 'setTimeout');

        await usernameInput.setValue('Username');
        await passwordInput.setValue('Password');

        expect(wrapper.find('.sw-alert').exists()).toBe(false);

        await wrapper.get('.sw-login-login').trigger('submit');

        await flushPromises();

        // first call is emitting the `login-error`, the second is the timeout that clears the warning
        expect(setTimeout).toHaveBeenCalledTimes(2);
        expect(setTimeout).toHaveBeenLastCalledWith(expect.any(Function), 1000);

        expect(wrapper.get('[role="banner"]').text()).toBe('["sw-login.index.messageAuthThrottled",{"seconds":1},0]');

        // advance the timer to make the warning disappear
        jest.advanceTimersByTime(1001);
        await flushPromises();

        expect(wrapper.find('.sw-alert').exists()).toBe(false);
    });

    it('should show an inline error banner for invalid credentials', async () => {
        const invalidCredentialsError = {
            config: {
                url: 'test.test.de',
            },
            response: {
                data: {
                    errors: {
                        status: 401,
                        code: '6',
                    },
                },
            },
        };

        const { wrapper, usernameInput, passwordInput } = await createWrapper(
            false,
            true,
            'https://sso.test',
            invalidCredentialsError,
        );

        await usernameInput.setValue('Username');
        await passwordInput.setValue('Password');

        expect(wrapper.find('.sw-login__error-banner').exists()).toBe(false);

        await wrapper.get('.sw-login-login').trigger('submit');

        await flushPromises();

        expect(wrapper.get('.sw-login__error-banner').text()).toBe('["sw-login.index.messageInvalidCredentials"]');
    });

    it('should show a generic error banner for malformed login error responses', async () => {
        const malformedError = {
            config: {
                url: 'test.test.de',
            },
            response: {},
        };

        const { wrapper, usernameInput, passwordInput } = await createWrapper(
            false,
            true,
            'https://sso.test',
            malformedError,
        );

        await usernameInput.setValue('Username');
        await passwordInput.setValue('Password');

        await wrapper.get('.sw-login-login').trigger('submit');

        await flushPromises();

        expect(wrapper.get('.sw-login__error-banner').text()).toBe(
            '["sw-login.index.messageGeneralRequestError",{"url":"test.test.de"}]',
        );
        expect(wrapper.emitted('is-not-loading')).toBeTruthy();
    });

    it('should show a generic error banner without a URL when the malformed response has none', async () => {
        const malformedError = {
            response: {},
        };

        const { wrapper, usernameInput, passwordInput } = await createWrapper(
            false,
            true,
            'https://sso.test',
            malformedError,
        );

        await usernameInput.setValue('Username');
        await passwordInput.setValue('Password');

        await wrapper.get('.sw-login-login').trigger('submit');

        await flushPromises();

        expect(wrapper.get('.sw-login__error-banner').text()).toBe('["sw-login.index.messageGeneralError"]');
    });

    it('should emit the loaded login config so the page does not need to fetch it again', async () => {
        const { wrapper } = await createWrapper(true);

        expect(wrapper.emitted('config-loaded')).toEqual([
            [{ useDefault: true, ssoProviders: [], url: 'https://sso.test' }],
        ]);
    });

    it('should fall back to the password login when the login config request fails', async () => {
        const { wrapper, usernameInput, passwordInput } = await createWrapper(true, true, 'https://sso.test', null, true);

        expect(wrapper.find('.sw-login__view-loader').exists()).toBe(false);
        expect(wrapper.find('.sw-login__sso').exists()).toBe(false);
        expect(usernameInput.exists()).toBe(true);
        expect(passwordInput.exists()).toBe(true);
    });

    it('should handle login', async () => {
        const { wrapper, usernameInput, passwordInput, rememberMeCheckbox } = await createWrapper(true);

        await usernameInput.setValue('admin');
        await passwordInput.setValue('admin');

        await rememberMeCheckbox.setChecked(true);

        const button = wrapper.find('button');
        await button.trigger('submit');

        await flushPromises();

        const expectedDuration = new Date();
        expectedDuration.setDate(expectedDuration.getDate() + 14);
        const rememberMeDuration = Number(localStorage.getItem('rememberMe'));
        expect(rememberMeDuration).toBeGreaterThan(1600000);
        expect(rememberMeDuration).toBeLessThanOrEqual(+expectedDuration);
    });

    /**
     * The login page ignored the system default language and showed English.
     * @regression
     * @see https://github.com/shopware/shopware/issues/14373
     */
    it('should use the system fallback locale when browser and english fallbacks are unavailable', async () => {
        Object.defineProperty(window.navigator, 'language', {
            value: 'es-ES',
            configurable: true,
        });
        Object.defineProperty(window.navigator, 'languages', {
            value: ['es-ES'],
            configurable: true,
        });

        useSystem().locales.value = [];
        useSystem().registerAdminLocale('zh-CN');
        Shopwell.Application.getContainer('factory').locale.setSystemFallbackLocale('zh-CN');

        const setAdminLocaleSpy = jest.spyOn(Shopwell.Store.get('session'), 'setAdminLocale');

        await createWrapper(true);

        expect(setAdminLocaleSpy).toHaveBeenCalledWith('zh-CN');
    });

    it('should redirect for SSO login', async () => {
        const navigateToSpy = jest.fn();
        const component = await wrapTestComponent('sw-login-login', { sync: true });
        component.methods._navigateTo = navigateToSpy;

        mount(component, {
            global: {
                mocks: {
                    $t: (...args) => JSON.stringify([...args]),
                },
                provide: {
                    loginService: {
                        loginByUsername: () => Promise.resolve(),
                        setRememberMe: () => {},
                        getLoginTemplateConfig: () => {
                            return Promise.resolve({ useDefault: false, ssoProviders: [], url: 'https://sso.test' });
                        },
                    },
                    userService: {},
                    licenseViolationService: {},
                    oauth2LoginService: {
                        listChannels: () => Promise.resolve([]),
                    },
                },
                stubs: {
                    'router-view': true,
                    'sw-loader': true,
                    'sw-text-field': true,
                    'sw-text-field-deprecated': true,
                    'sw-contextual-field': true,
                    'sw-block-field': true,
                    'router-link': true,
                    'sw-checkbox-field': true,
                    'sw-checkbox-field-deprecated': true,
                    'sw-base-field': true,
                    'sw-field-error': true,
                    'sw-field-copyable': true,
                    'sw-inheritance-switch': true,
                    'sw-ai-copilot-badge': true,
                    'sw-help-text': true,
                },
            },
        });

        await flushPromises();

        expect(navigateToSpy).toHaveBeenCalledWith('https://sso.test');
        expect(sessionStorage.getItem('sw-sso-session')).toBe('true');
        expect(sessionStorage.getItem('sw-sso-restore-previous-route')).toBe('true');
    });

    it('should render a button for every third party login channel and start its round trip', async () => {
        const oauth2Channels = [
            {
                technicalName: 'google',
                labelSnippet: 'sso.oauth2.channel.google',
                icon: null,
                startUrl: '/api/oauth2-login/admin/google',
            },
            {
                technicalName: 'wechat',
                labelSnippet: 'sso.oauth2.channel.wechat',
                icon: null,
                startUrl: '/api/oauth2-login/admin/wechat',
            },
        ];

        const navigateToSpy = jest.fn();
        const { wrapper } = await createWrapper(true, true, 'https://sso.test', null, false, {
            oauth2Channels,
            navigateTo: navigateToSpy,
        });

        const buttons = wrapper.findAll('.sw-login__oauth2-button');

        expect(buttons).toHaveLength(2);
        expect(buttons[0].text()).toBe('["sso.oauth2.channel.google"]');

        await buttons[1].trigger('click');

        expect(navigateToSpy).toHaveBeenCalledWith('/api/oauth2-login/admin/wechat');
    });

    it('should not render the third party login section when the shop offers no channel', async () => {
        const { wrapper } = await createWrapper(true);

        expect(wrapper.find('.sw-login__oauth2').exists()).toBe(false);
    });

    it('should fall back to the technical name of a channel without a label', async () => {
        const channel = {
            technicalName: 'unknown',
            labelSnippet: 'sso.oauth2.channel.unknown',
            icon: null,
            startUrl: '/api/oauth2-login/admin/unknown',
        };

        const { wrapper } = await createWrapper(true, true, 'https://sso.test', null, false, {
            oauth2Channels: [channel],
            $te: () => false,
        });

        expect(wrapper.get('.sw-login__oauth2-button').text()).toBe(
            '["sw-login.index.oauth2LoginWith",{"channel":"unknown"}]',
        );
    });

    it('should show the reason of a failed third party login and clear it afterwards', async () => {
        document.cookie = 'oauth2LoginError=SSO_OAUTH2__IDENTITY_NOT_BOUND; path=/';

        const { wrapper } = await createWrapper(true);

        expect(wrapper.get('.sw-login__oauth2-error-banner').text()).toBe('["sw-login.index.oauth2ErrorNotLinked"]');
        expect(document.cookie).not.toContain('oauth2LoginError');
    });

    it('should not show a third party login error without the cookie', async () => {
        const { wrapper } = await createWrapper(true);

        expect(wrapper.find('.sw-login__oauth2-error-banner').exists()).toBe(false);
    });

    it.each([
        ['SSO_OAUTH2__MISSING_VERIFIED_EMAIL', 'sw-login.index.oauth2ErrorNotLinked'],
        ['SSO_OAUTH2__CHANNEL_DISABLED', 'sw-login.index.oauth2ErrorNotAvailable'],
        ['SSO_OAUTH2__AUTHORIZATION_FAILED', 'sw-login.index.oauth2ErrorFailed'],
    ])('should render login message for %s', async (code, message) => {
        document.cookie = `oauth2LoginError=${code}; path=/`;
        const { wrapper } = await createWrapper(true);
        expect(wrapper.get('.sw-login__oauth2-error-banner').text()).toBe(JSON.stringify([message]));
    });
});
