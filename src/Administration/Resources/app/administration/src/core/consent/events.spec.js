import { ConsentEvent, dispatchConsentEvent, isConsentEvent, isConsentEventType } from './events';

const consent = { name: 'extension_consent', scopeName: 'system', status: 'accepted' };

describe('src/core/consent/events.ts', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('creates a consent event with timestamp', () => {
        const consentEvent = new ConsentEvent('consent_status_change', consent);

        expect(consentEvent.eventName).toBe('consent_status_change');
        expect(consentEvent.eventProperties).toEqual(consent);
        expect(consentEvent.timestamp).toBeInstanceOf(Date);
    });

    /**
     * Consent events reached Amplitude out of order because they shared timestamps.
     * @regression
     * @see https://github.com/shopware/shopware/pull/15587
     */
    it('creates consent events with strictly increasing timestamps', () => {
        jest.setSystemTime(new Date('2026-01-01T10:00:00.000Z'));

        const firstEvent = new ConsentEvent('consent_status_change', consent);
        const secondEvent = new ConsentEvent('consent_status_change', consent);

        expect(secondEvent.timestamp.getTime()).toBe(firstEvent.timestamp.getTime() + 1);
    });

    it('dispatches consent events', () => {
        const emitSpy = jest.spyOn(Shopwell.Utils.EventBus, 'emit');

        dispatchConsentEvent('consent_status_change', consent);

        expect(emitSpy).toHaveBeenCalledWith('consent', expect.any(ConsentEvent));
        expect(emitSpy.mock.calls[0][1]).toMatchObject({
            eventName: 'consent_status_change',
            eventProperties: consent,
        });
    });

    describe('isConsentEvent', () => {
        it('checks the prototype', () => {
            expect(isConsentEvent(new ConsentEvent('consent_status_change', consent))).toBe(true);

            expect(
                isConsentEvent({
                    eventName: 'consent_status_change',
                    eventProperties: consent,
                }),
            ).toBe(false);
        });

        it('compares the eventName property', () => {
            const event = new ConsentEvent('consent_status_change', consent);

            expect(isConsentEventType(event, 'consent_status_change')).toBe(true);
            expect(isConsentEventType(event, 'unknown_event')).toBe(false);
        });
    });
});
