// W37/W38: single source of truth for pixel parameters.
// PIXEL_LINE_MAX is 32 per the v4 inspector and studio-v4 ensurePixelParams.
// FIRMWARE TRUTH UNVERIFIED — confirm against the P4 pixel node before
// relying on lines 17-32 in a show.
// Effect names are NOT normalised here: the canonical form is UPPERCASE via
// ShowduinoPixelAuthoring.canonicalizeEffect (authoring) and the deploy
// path, which also accepts any capitalisation at the boundary. Do not add a
// second, lowercase effect enum here (see W38 notes in STATUS.md).
// PIXEL_SPEED_DEFAULT is 50, the deploy/authoring value; the professional
// inspector and v4 previously defaulted to 100 and 120.
'use strict';
window.ShowduinoPixelConstants = Object.freeze({
  PIXEL_LINE_MIN: 1,
  PIXEL_LINE_MAX: 32,
  PIXEL_SPEED_DEFAULT: 50, // W38: one speed default (deploy value wins)
});
