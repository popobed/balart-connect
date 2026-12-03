'use strict';

const TRANSITIONS = Object.freeze({
  REQUESTED: Object.freeze(['ESCROW_FUNDED', 'CANCELLED']),
  ESCROW_FUNDED: Object.freeze(['RINGING', 'CANCELLED', 'DISPUTED']),
  RINGING: Object.freeze(['IN_PROGRESS', 'CANCELLED', 'DISPUTED']),
  IN_PROGRESS: Object.freeze(['COMPLETED', 'CANCELLED', 'DISPUTED']),
  COMPLETED: Object.freeze(['DISPUTED']),
  CANCELLED: Object.freeze([]),
  DISPUTED: Object.freeze([]),
});

function assertSessionTransition(current, next) {
  const allowed = TRANSITIONS[current];
  if (!allowed || !allowed.includes(next)) {
    throw new Error(`Illegal session state transition: ${current} -> ${next}`);
  }
  return next;
}

module.exports = { TRANSITIONS, assertSessionTransition };
