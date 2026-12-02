'use strict';

const TRANSITIONS = Object.freeze({
  REQUESTED: Object.freeze(['ESCROW_FUNDED']),
  ESCROW_FUNDED: Object.freeze(['RINGING']),
  RINGING: Object.freeze(['IN_PROGRESS']),
  IN_PROGRESS: Object.freeze(['COMPLETED']),
  COMPLETED: Object.freeze([]),
});

function assertSessionTransition(current, next) {
  const allowed = TRANSITIONS[current];
  if (!allowed || !allowed.includes(next)) {
    throw new Error(`Illegal session state transition: ${current} -> ${next}`);
  }
  return next;
}

module.exports = { TRANSITIONS, assertSessionTransition };
