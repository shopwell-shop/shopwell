/**
 * @sw-package framework
 */

import './sw-notification-center-item.scss';
import template from './sw-notification-center-item.html.twig';

/**
 * @private
 */
export default {
    template,

    mixins: [Shopwell.Mixin.getByName('notification-translation')],

    emits: ['center-close'],

    props: {
        notification: {
            type: Object,
            required: true,
        },
    },

    computed: {
        statusIcon() {
            switch (this.notification.variant) {
                case 'attention':
                case 'warning':
                    return 'regular-exclamation-triangle';
                case 'critical':
                case 'error':
                    return 'regular-exclamation-circle';
                default:
                    return 'regular-info-circle';
            }
        },

        hasStatusTitle() {
            return ['global.default.warning', 'global.default.error', 'global.default.info'].includes(
                this.notification.title,
            );
        },

        itemHeaderClass() {
            return {
                'sw-notification-center-item__header--is-new': !this.notification.visited,
            };
        },

        notificationActions() {
            return (this.notification.actions ?? []).filter((action) => {
                return action.route;
            });
        },
    },

    methods: {
        isNotificationFromSameDay() {
            const timestamp = this.notification.timestamp;
            const now = new Date();
            return (
                timestamp.getDate() === now.getDate() &&
                timestamp.getMonth() === now.getMonth() &&
                timestamp.getFullYear() === now.getFullYear()
            );
        },

        onDelete() {
            Shopwell.Store.get('notification').removeNotification(this.notification);
        },

        actionLink(action) {
            if (Shopwell.Utils.string.isUrl(action.route)) {
                return { as: 'a', href: action.route, target: '_blank', rel: 'noopener noreferrer' };
            }

            return { as: 'router-link', to: action.route };
        },
    },
};
