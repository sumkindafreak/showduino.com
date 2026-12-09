// Showduino cue failure policy (round-2 cue-policy workstream).
// JavaScript mirror of firmware protocol/showduino_cue_policy.h — keep
// the two in step. One classification, used by every layer that can
// fail a cue: the .shdo compiler (firmware validates an author's
// declared `cueClass` against the default for the clip type/route),
// Studio (this file), and the P4 runtime (decides abort / continue /
// fail-safe from the compiled command at dispatch time).
//
// Classes (Toby's program item 3 settles the open HIGHs question
// "should a missing pixel receipt abort the show like audio does?":
// no — pixel cues are decorative by default, so a missing pixel
// receipt is logged and the show continues; foreground audio is
// production-critical and aborts):
//   decorative          pixel effects, ambience bed, volume trims,
//                       log/test cues. Bounded retries, then continue.
//   production-critical foreground audio, lamp cues, blackout. Bounded
//                       retries, then a controlled show stop (outputs
//                       to a safe state, operator-visible reason).
//   safety-critical     ESTOP pixels, every MOSFET output, emergency
//                       cues. No cue retry at all: invoke the fail-safe
//                       immediately (all-off / ESTOP latch). Retrying a
//                       safety cue could re-energise an output the
//                       fail-safe just switched off.
//
// Retry bounds are deliberately small: a retry is a second chance for
// a lost packet, not a loop. Retries are deduplicated at every
// receiver (firmware protocol/showduino_cue_dedup.h), so a retried cue
// executes exactly once even if the original acknowledgement was lost.
//
// Node-loss ESTOP reconciliation (AUD-C01, 3-abort rule):
//   * safety-critical node loss  -> fail-safe immediately (no 3-count);
//   * production-critical loss   -> controlled stop, counts toward the
//     existing 3-consecutive-abort ESTOP streak;
//   * decorative node loss      -> continue after retries, never counts
//     toward the streak, never aborts.
//
// Unknown commands classify as production-critical: failing safe
// (stop) rather than silently continuing is the right default for a
// cue the runtime does not recognise.
(function () {
  'use strict';

  const CueClass = Object.freeze({
    DECORATIVE: 'decorative',
    PRODUCTION_CRITICAL: 'production-critical',
    SAFETY_CRITICAL: 'safety-critical'
  });

  const FailureAction = Object.freeze({
    CONTINUE: 'continue',
    CONTROLLED_STOP: 'controlled-stop',
    FAIL_SAFE: 'fail-safe'
  });

  const FailureKind = Object.freeze({
    RECEIPT_TIMEOUT: 'receipt-timeout',
    REJECTED: 'rejected',
    NODE_LOSS: 'node-loss',
    OFFLINE_AT_START: 'offline-at-start'
  });

  // Retry pacing in milliseconds (mirrors firmware CueRetry, 500 ms).
  const RETRY_INTERVAL_MS = 500;

  // Maximum retries AFTER the first attempt (attempts = retries + 1).
  // Safety cues are never retried: the fail-safe runs instead.
  function maxRetries(cueClass) {
    switch (cueClass) {
      case CueClass.DECORATIVE: return 2; // 3 attempts total
      case CueClass.PRODUCTION_CRITICAL: return 3; // 4 attempts total
      case CueClass.SAFETY_CRITICAL: return 0; // no retry, fail-safe
      default: return 0;
    }
  }

  // Parse an authored cueClass string. Accepts the canonical names plus
  // short aliases ("production", "critical", "safety", "deco"). Returns
  // null for anything else (caller refuses the document).
  function parseClass(text) {
    if (!text || typeof text !== 'string') return null;
    const value = text.trim().toLowerCase();
    if (value === 'decorative' || value === 'deco') return CueClass.DECORATIVE;
    if (value === 'production-critical' || value === 'production' || value === 'critical') {
      return CueClass.PRODUCTION_CRITICAL;
    }
    if (value === 'safety-critical' || value === 'safety') return CueClass.SAFETY_CRITICAL;
    return null;
  }

  // Default class for a compiled runtime command. This is the runtime's
  // only source of truth once a cue is on the wire: the .shdo cueClass
  // declaration is validated against this default at compile time (a
  // safety default may never be downgraded), and the P4 classifies the
  // command again at dispatch, so a hand-built timeline cannot smuggle
  // a MOSFET cue in as decorative.
  function classifyCommand(command) {
    const cmd = String(command || '');
    if (!cmd) return CueClass.PRODUCTION_CRITICAL;
    // Safety first: ESTOP / emergency / MOSFET, in any spelling.
    if (cmd.startsWith('ESTOP:') || cmd.startsWith('EMERGENCY:') || cmd.startsWith('MOSFET:')) {
      return CueClass.SAFETY_CRITICAL;
    }
    // Foreground audio on the Audio Node is the story: PLAY / LOOP / STOP.
    // VOLUME alone is decorative (a wrong volume is survivable).
    if (cmd.startsWith('AUDIO:NODE:PLAY') || cmd.startsWith('AUDIO:NODE:LOOP') ||
        cmd.startsWith('AUDIO:NODE:STOP')) {
      return CueClass.PRODUCTION_CRITICAL;
    }
    if (cmd.startsWith('AUDIO:NODE:VOLUME:')) return CueClass.DECORATIVE;
    // Audio-node pixel line is a pixel effect, not foreground audio.
    if (cmd.startsWith('AUDIO:NODE:PIXEL:')) return CueClass.DECORATIVE;
    // Lamp cues (flame is story-critical in The Chamber): production.
    if (cmd.startsWith('LAMP:')) return CueClass.PRODUCTION_CRITICAL;
    // Pixel: blackout / off at show end matters; every other pixel cue
    // is a decorative effect.
    if (cmd.startsWith('PIXEL:')) {
      if (cmd.includes(':BLACKOUT') || cmd.includes(':OFF')) return CueClass.PRODUCTION_CRITICAL;
      return CueClass.DECORATIVE;
    }
    // Ambience bed is decorative; stopping it is production-critical
    // (a bed that will not stop is audible through the next scene).
    if (cmd.startsWith('AMBIENCE:')) {
      if (cmd.startsWith('AMBIENCE:STOP')) return CueClass.PRODUCTION_CRITICAL;
      return CueClass.DECORATIVE;
    }
    // Log / test markers never affect the audience.
    if (cmd.startsWith('INTERNAL:')) return CueClass.DECORATIVE;
    return CueClass.PRODUCTION_CRITICAL; // unknown: fail safe, stop.
  }

  // Default class for an authored clip, by clip type and device route.
  // `route` is the device binding route ('' when unbound). Used by the
  // .shdo compiler and Studio; the runtime re-derives from the command.
  function classifyClipType(type, route) {
    const clipType = String(type || '').toLowerCase();
    const bindingRoute = String(route || '');
    if (!clipType) return CueClass.PRODUCTION_CRITICAL;
    if (clipType === 'mosfet') return CueClass.SAFETY_CRITICAL;
    if (clipType === 'pixel') {
      // ESTOP-node pixels are safety cues even though they look like pixels.
      if (bindingRoute === 'estop-node-pixels') return CueClass.SAFETY_CRITICAL;
      return CueClass.DECORATIVE;
    }
    if (clipType === 'audio') {
      if (bindingRoute === 'p4-ambience') return CueClass.DECORATIVE;
      return CueClass.PRODUCTION_CRITICAL;
    }
    if (clipType === 'lamp' || clipType === 'lighting' || clipType === 'fx') {
      return CueClass.PRODUCTION_CRITICAL;
    }
    if (clipType === 'test' || clipType === 'log') return CueClass.DECORATIVE;
    return CueClass.PRODUCTION_CRITICAL;
  }

  // What happens when a cue of this class fails, after its retries are
  // exhausted (or immediately, for safety cues, which have no retries).
  function failureAction(cueClass) {
    switch (cueClass) {
      case CueClass.DECORATIVE: return FailureAction.CONTINUE;
      case CueClass.PRODUCTION_CRITICAL: return FailureAction.CONTROLLED_STOP;
      case CueClass.SAFETY_CRITICAL: return FailureAction.FAIL_SAFE;
      default: return FailureAction.CONTROLLED_STOP;
    }
  }

  // Does a failed cue of this class count toward the AUD-C01
  // 3-consecutive-node-loss-abort ESTOP streak? Decorative failures
  // never do; safety failures escalate immediately instead of counting.
  function countsTowardNodeLossEstop(cueClass) {
    return cueClass === CueClass.PRODUCTION_CRITICAL;
  }

  // A declared cueClass may upgrade a cue (decorative -> production, or
  // anything -> safety) but may never downgrade a safety default: an
  // author must not be able to relabel a MOSFET or ESTOP-pixel cue as
  // decorative and thereby dodge the fail-safe. Returns false when the
  // declaration is a forbidden downgrade.
  function declarationAllowed(declared, def) {
    if (def === CueClass.SAFETY_CRITICAL && declared !== CueClass.SAFETY_CRITICAL) {
      return false;
    }
    return true;
  }

  window.ShowduinoCuePolicy = Object.freeze({
    CueClass,
    FailureAction,
    FailureKind,
    RETRY_INTERVAL_MS,
    maxRetries,
    parseClass,
    classifyCommand,
    classifyClipType,
    failureAction,
    countsTowardNodeLossEstop,
    declarationAllowed
  });
})();
