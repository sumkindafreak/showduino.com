// W37/W38: single source of truth for pixel parameters.
//
// AUD-H23: there is ONE physical pixel line, not 32. Firmware has exactly
// one general-purpose show line (P4 GPIO23, "the only general-purpose local
// Show Pixel Line"); neither compiler reads `line`, so clips authored on
// "L1" and "L2" of the same output used to land on the same strip with
// overlapping ranges. PIXEL_LINE_MAX is therefore 1: `line` survives only
// as a legacy import field that is always normalised to 1, and real
// addressing is startPixel + length within the single strip, with segment
// slots allocated by ShowduinoPixelAuthoring.allocatePixelSegments.
//
// DECISION FOR TOBY TO CONFIRM: this keeps the `line` field (forced to 1)
// rather than deleting it, so old projects still import. If he would rather
// the field disappeared from the Lab/inspector entirely, that is a small
// follow-up — the runtime behaviour is the same either way.
// Effect names are NOT normalised here: the canonical form is UPPERCASE via
// ShowduinoPixelAuthoring.canonicalizeEffect (authoring) and the deploy
// path, which also accepts any capitalisation at the boundary. Do not add a
// second, lowercase effect enum here (see W38 notes in STATUS.md).
// PIXEL_SPEED_DEFAULT is 50, the deploy/authoring value; the professional
// inspector and v4 previously defaulted to 100 and 120.
'use strict';
window.ShowduinoPixelConstants = Object.freeze({
  PIXEL_LINE_MIN: 1,
  PIXEL_LINE_MAX: 1,
  PIXEL_SPEED_DEFAULT: 50, // W38: one speed default (deploy value wins)
});
