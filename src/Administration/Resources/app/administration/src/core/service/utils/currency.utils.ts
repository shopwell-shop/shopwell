/** @sw-package framework */
/**
 * The number of fraction digits of a currency, e.g. 2 for CNY and 0 for JPY. The amounts of the
 * gateway are stored in the smallest unit of the currency, so this is what they are divided by.
 *
 * @private
 */
export function getCurrencyFractionDigits(currency: string | null | undefined): number {
    if (!currency) {
        return 2;
    }

    try {
        const { maximumFractionDigits } = new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions();

        return maximumFractionDigits ?? 2;
    } catch {
        return 2;
    }
}

/**
 * Parse decimal digits before scaling so currency precision is exact.
 *
 * @private
 */
export function parseMinorUnits(value: string | number | null | undefined, currency: string): number | null {
    if (value == null) {
        return null;
    }

    const digits = getCurrencyFractionDigits(currency);
    const pattern = digits === 0 ? /^(-?\d+)$/ : new RegExp(`^(-?\\d+)(?:\\.(\\d{1,${digits}}))?$`);
    const parts = pattern.exec(String(value).trim());
    if (!parts) {
        return null;
    }

    const minorUnits = Number(parts[1] + (parts[2] ?? '').padEnd(digits, '0'));
    return Number.isSafeInteger(minorUnits) ? minorUnits : null;
}

/**
 * The inverse of {@see parseMinorUnits()}, for prefilling a form from a stored amount.
 *
 * @private
 */
export function fromMinorUnits(minorUnits: number | null | undefined, currency = 'CNY'): string {
    if (minorUnits === null || minorUnits === undefined || !Number.isFinite(minorUnits)) {
        return '';
    }

    const digits = getCurrencyFractionDigits(currency);
    const factor = 10 ** digits;
    const sign = minorUnits < 0 ? '-' : '';
    const absolute = Math.abs(Math.trunc(minorUnits));
    const integer = Math.floor(absolute / factor);

    if (digits === 0) {
        return `${sign}${integer}`;
    }

    const fraction = String(absolute % factor).padStart(digits, '0');

    return `${sign}${integer}.${fraction}`;
}
