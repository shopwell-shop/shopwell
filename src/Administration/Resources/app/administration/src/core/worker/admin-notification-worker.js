/**
 * @sw-package framework
 */

const { Service } = Shopwell;
const READ_NOTIFICATION = 'notification.lastReadAt';

/**
 * Maps a backend notification status to a default title snippet key, mirroring the
 * defaults the `notification` mixin applies to frontend notifications. Only the statuses
 * emitted by Shopwell core are mapped (`info`, `warning`, `positive`); any other status
 * keeps no title, preserving the previous behaviour.
 */
const STATUS_TITLE_MAP = {
    info: 'global.default.info',
    warning: 'global.default.warning',
    positive: 'global.default.success',
};

/**
 * @private
 */
export default class AdminNotificationWorker {
    constructor() {
        this._notificationService = Service('notificationsService');
        this._userService = Service('userService');
        this._notiticationInterval = 5000;
        this._notiticationTimeoutId = null;
        this._timestamp = null;
        this._limit = 5;
    }

    start() {
        if (!Shopwell.Context.app.config.adminWorker.enableNotificationWorker) {
            return;
        }

        this.fetchUserConfig().then(() => {
            this.loadNotifications();
        });
    }

    loadNotifications() {
        this._notificationService
            .fetchNotifications(this._limit, this._timestamp)
            .then(({ notifications, timestamp }) => {
                notifications.forEach((notification) => {
                    this.createNotification(notification);
                });

                if (timestamp) {
                    this._timestamp = timestamp;
                    Shopwell.Service('userConfigService').upsert({
                        [READ_NOTIFICATION]: { timestamp },
                    });
                }
            })
            .catch((error) => {
                console.error('Error while fetching notifications', error);
            });

        this._notiticationTimeoutId = setTimeout(() => {
            this.loadNotifications();
        }, this._notiticationInterval);
    }

    terminate() {
        if (this._notiticationTimeoutId) {
            clearTimeout(this._notiticationTimeoutId);
            this._notiticationTimeoutId = null;
        }
    }

    createNotification({ id, status: variant, message, actions }) {
        const store = Shopwell.Store.get('notification');
        if (store.notifications[id]) {
            return;
        }

        const notification = {
            uuid: id,
            variant,
            message,
            actions: actions ?? [],
        };

        const title = STATUS_TITLE_MAP[variant];
        if (title) {
            notification.title = title;
        }

        store.createNotification(notification);
    }

    async fetchUserConfig() {
        const value = (await Shopwell.Service('userConfigService').search([READ_NOTIFICATION]))?.data?.[READ_NOTIFICATION];

        if (value) {
            this._timestamp = value.timestamp;
        } else {
            // If no timestamp is found, fetch the user's creation date as a fallback
            const userResponse = await this._userService.getUser();
            this._timestamp = userResponse.data.createdAt.timestamp;
        }
    }
}
