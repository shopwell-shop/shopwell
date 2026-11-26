/**
 * @sw-package framework
 */
import type { ConsentDTO } from './consent.store';

type ConsentEvents = {
    consent_status_change: ConsentDTO;
};

type ConsentEventName = keyof ConsentEvents;

class ConsentEvent<N extends ConsentEventName> {
    static #lastConsentEventTimestamp = 0;

    public readonly timestamp: Date;

    constructor(
        public readonly eventName: N,
        public readonly eventProperties: ConsentEvents[N],
        timestamp = new Date(Math.max(Date.now(), ConsentEvent.#lastConsentEventTimestamp + 1)),
    ) {
        this.timestamp = timestamp;
        ConsentEvent.#lastConsentEventTimestamp = this.timestamp.getTime();
    }
}

function dispatchConsentEvent<N extends ConsentEventName>(eventName: N, eventProperties: ConsentEvents[N]): void {
    Shopwell.Utils.EventBus.emit('consent', new ConsentEvent(eventName, eventProperties));
}

function isConsentEvent(event: unknown): event is ConsentEvent<ConsentEventName> {
    return event instanceof ConsentEvent;
}

function isConsentEventType<N extends ConsentEventName>(
    event: ConsentEvent<ConsentEventName>,
    name: N,
): event is ConsentEvent<N> {
    return event.eventName === name;
}

/** @private */
export { ConsentEvent, dispatchConsentEvent, isConsentEvent, isConsentEventType, type ConsentEventName, type ConsentEvents };
