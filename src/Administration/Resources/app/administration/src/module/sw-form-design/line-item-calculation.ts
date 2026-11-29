/** @sw-package framework */
import Decimal from 'decimal.js';

// Covers the exponent range of JSON numbers and carry from summing up to 2^32 rows.
const CellDecimal = Decimal.clone({ precision: 650 });

/** @private */
export function lineItemProduct(
    row: Record<string, unknown>,
    [
        leftKey,
        rightKey,
    ]: [
        string,
        string,
    ],
    integer = false,
) {
    const left = row[leftKey];
    const right = row[rightKey];
    if (typeof left !== 'number' || typeof right !== 'number') {
        return undefined;
    }
    const product = new CellDecimal(left).times(right);
    const number = product.toNumber();
    if (!Number.isFinite(number) || !product.equals(number) || (integer && !Number.isSafeInteger(number))) {
        return NaN;
    }
    return number;
}

/** @private */
export function lineItemTotal(rows: Record<string, unknown>[], key: string): string | null {
    let sum: Decimal | undefined;
    for (const row of rows) {
        const amount = row[key];
        if (typeof amount === 'number') {
            if (!Number.isFinite(amount)) {
                return null;
            }
            sum = sum ? sum.plus(amount) : new CellDecimal(amount);
        }
    }
    return sum?.toFixed() ?? null;
}
