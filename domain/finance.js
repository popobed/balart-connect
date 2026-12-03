'use strict';

const MAX_MINOR_UNITS = BigInt(Number.MAX_SAFE_INTEGER);

function toMinorUnits(value, fieldName) {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') {
    throw new TypeError(`${fieldName} must be an integer amount in minor units`);
  }
  const text = String(value);
  if (!/^(0|[1-9]\d*)$/.test(text)) {
    throw new RangeError(`${fieldName} must be a non-negative integer amount in minor units`);
  }
  const amount = BigInt(text);
  if (amount > MAX_MINOR_UNITS) {
    throw new RangeError(`${fieldName} exceeds the supported minor-unit limit`);
  }
  return amount;
}

function calculateSessionCharge(rateMinorPerMinute, durationSeconds) {
  const rate = toMinorUnits(rateMinorPerMinute, 'rateMinorPerMinute');
  if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 0) {
    throw new RangeError('durationSeconds must be a non-negative safe integer');
  }
  const charge = (rate * BigInt(durationSeconds) + 30n) / 60n;
  if (charge > MAX_MINOR_UNITS) throw new RangeError('session charge exceeds the supported minor-unit limit');
  return charge;
}

function splitCommission(grossMinor, commissionBasisPoints) {
  const gross = toMinorUnits(grossMinor, 'grossMinor');
  if (!Number.isInteger(commissionBasisPoints) || commissionBasisPoints < 0 || commissionBasisPoints > 10000) {
    throw new RangeError('commissionBasisPoints must be an integer from 0 to 10000');
  }
  const fee = gross * BigInt(commissionBasisPoints) / 10000n;
  return { grossMinor: gross, commissionMinor: fee, interpreterMinor: gross - fee };
}

module.exports = { MAX_MINOR_UNITS, toMinorUnits, calculateSessionCharge, splitCommission };
