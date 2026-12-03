'use strict';

const assert = require('assert');
const { calculateSessionCharge, splitCommission, toMinorUnits } = require('../domain/finance');
const { assertSessionTransition } = require('../src/lib/state-machine');

assert.strictEqual(calculateSessionCharge(1000, 60), 1000n);
assert.strictEqual(calculateSessionCharge(1000, 30), 500n);
assert.strictEqual(calculateSessionCharge(1000, 1), 17n);
assert.deepStrictEqual(splitCommission(1001, 2000), {
  grossMinor: 1001n,
  commissionMinor: 200n,
  interpreterMinor: 801n,
});
assert.throws(() => toMinorUnits('1.5', 'amount'), RangeError);
assert.throws(() => toMinorUnits('-1', 'amount'), RangeError);

assert.strictEqual(assertSessionTransition('REQUESTED', 'ESCROW_FUNDED'), 'ESCROW_FUNDED');
assert.strictEqual(assertSessionTransition('ESCROW_FUNDED', 'RINGING'), 'RINGING');
assert.strictEqual(assertSessionTransition('RINGING', 'IN_PROGRESS'), 'IN_PROGRESS');
assert.strictEqual(assertSessionTransition('IN_PROGRESS', 'COMPLETED'), 'COMPLETED');
assert.strictEqual(assertSessionTransition('REQUESTED', 'CANCELLED'), 'CANCELLED');
assert.strictEqual(assertSessionTransition('IN_PROGRESS', 'CANCELLED'), 'CANCELLED');
assert.strictEqual(assertSessionTransition('IN_PROGRESS', 'DISPUTED'), 'DISPUTED');
assert.strictEqual(assertSessionTransition('COMPLETED', 'DISPUTED'), 'DISPUTED');
assert.throws(() => assertSessionTransition('REQUESTED', 'IN_PROGRESS'), /Illegal session state transition/);
assert.throws(() => assertSessionTransition('COMPLETED', 'RINGING'), /Illegal session state transition/);

console.log('Module A domain checks passed.');
