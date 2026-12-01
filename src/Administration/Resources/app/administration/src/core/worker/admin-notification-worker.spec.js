/**
 * @sw-package framework
 */

import AdminNotificationWorker from 'src/core/worker/admin-notification-worker';

describe('src/core/worker/admin-notification-worker', () => {
    let notificationService;
    let userService;

    beforeAll(() => {
        notificationService = {
            fetchNotifications: jest.fn(),
        };
        userService = {
            getUser: jest.fn(),
        };
        Shopwell.Service().register('notificationsService', () => notificationService);
        Shopwell.Service().register('userService', () => userService);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
    });

    it('should log an error when the notification fetching fails', async () => {
        notificationService.fetchNotifications.mockRejectedValue(new Error('Unexpected error'));
        const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

        const adminNotificationWorker = new AdminNotificationWorker();
        adminNotificationWorker.loadNotifications();

        await flushPromises();

        expect(consoleErrorSpy).toHaveBeenCalledWith('Error while fetching notifications', new Error('Unexpected error'));

        consoleErrorSpy.mockRestore();
    });

    /**
     * New users saw every historical admin notification.
     * @regression
     * @see https://github.com/shopware/shopware/pull/13813
     */
    it('should fallback to user creation date when no timestamp in config', async () => {
        jest.spyOn(Shopwell.Service('userConfigService'), 'search').mockResolvedValue({ data: {} });
        userService.getUser.mockResolvedValue({
            data: {
                createdAt: {
                    timestamp: '2025-01-01T10:00:00+00:00',
                },
            },
        });

        const adminNotificationWorker = new AdminNotificationWorker();
        await adminNotificationWorker.fetchUserConfig();

        expect(Shopwell.Service('userConfigService').search).toHaveBeenCalledWith(['notification.lastReadAt']);
        expect(userService.getUser).toHaveBeenCalled();
        expect(adminNotificationWorker._timestamp).toBe('2025-01-01T10:00:00+00:00');
    });

    /**
     * Backend-created notifications showed no translated headline.
     * @regression
     * @see https://github.com/shopware/shopware/issues/15838
     */
    it.each([
        ['info', 'global.default.info'],
        ['warning', 'global.default.warning'],
        ['positive', 'global.default.success'],
    ])('should derive the title key "%s" -> "%s" from the notification status', (status, expectedTitle) => {
        const createNotification = jest.fn();
        jest.spyOn(Shopwell.Store, 'get').mockReturnValue({ createNotification, notifications: {} });

        const adminNotificationWorker = new AdminNotificationWorker();
        adminNotificationWorker.createNotification({ id: 'notification-1', status, message: 'a-message' });

        expect(createNotification).toHaveBeenCalledWith({
            uuid: 'notification-1',
            actions: [],
            variant: status,
            message: 'a-message',
            title: expectedTitle,
        });
    });

    it('should not set a title for a status without a mapping', () => {
        const createNotification = jest.fn();
        jest.spyOn(Shopwell.Store, 'get').mockReturnValue({ createNotification, notifications: {} });

        const adminNotificationWorker = new AdminNotificationWorker();
        adminNotificationWorker.createNotification({ id: 'notification-1', status: 'neutral', message: 'a-message' });

        expect(createNotification).toHaveBeenCalledWith({
            uuid: 'notification-1',
            actions: [],
            variant: 'neutral',
            message: 'a-message',
        });
    });

    it('keeps the destination and identity of a notification received from the feed', async () => {
        const store = Shopwell.Store.get('notification');
        const action = { label: 'PT1016', route: { name: 'sw.finance.transferDetail', params: { id: 'transfer-1' } } };
        const received = { id: 'payout-1', status: 'warning', message: 'payoutFailed', actions: [action] };
        const create = jest.spyOn(store, 'createNotification');
        notificationService.fetchNotifications.mockResolvedValue({
            notifications: [received],
        });

        const worker = new AdminNotificationWorker();
        worker.loadNotifications();
        await flushPromises();
        worker.terminate();

        worker.createNotification(received);
        expect(create).toHaveBeenCalledTimes(1);
        expect(store.notifications['payout-1']).toMatchObject({ message: 'payoutFailed', actions: [action] });
    });

    it('should fetch user config and set timestamp when value exists', async () => {
        jest.spyOn(Shopwell.Service('userConfigService'), 'search').mockResolvedValue({
            data: {
                'notification.lastReadAt': {
                    timestamp: '2025-12-05T11:16:44+00:00',
                },
            },
        });

        const adminNotificationWorker = new AdminNotificationWorker();
        await adminNotificationWorker.fetchUserConfig();

        expect(Shopwell.Service('userConfigService').search).toHaveBeenCalledWith(['notification.lastReadAt']);
        expect(adminNotificationWorker._timestamp).toBe('2025-12-05T11:16:44+00:00');
        expect(userService.getUser).not.toHaveBeenCalled();
    });
});
