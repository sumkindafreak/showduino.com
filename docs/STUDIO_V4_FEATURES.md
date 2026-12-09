# Showduino Studio v4 — current feature map

Reviewed 20 October 2026. This is an authoring inventory, not a list of physically accepted runtime outputs. Relay is legacy; MOSFET software exists but pin/load acceptance remains open. Full SHDO editability does not imply persistent runtime support. See [deployment and membership](STUDIO_CREATOR_DEPLOYMENT.md).

## Main workspaces

- **Dashboard** — project stats and current Director -> Comms -> P4 -> Nodes architecture.
- **Timeline** — DAW-style tracks, drag/drop cue library, snapping, markers, clip inspector, preview and autosave.
- **Pixel FX Lab** — reusable segmented pixel effects and emergency-rule visualisation.
- **Audio** — project/show audio asset management.
- **Projects** — local `.shdo` projects and optional cloud sync.
- **Deploy** — readiness summary and SHDO export and operator-confirmed local-console SD persistence; separate load/start.
- **Nodes** — authored logical device-ID map and current hardware-role reference.
- **Diagnostics** — project authoring validation before deployment.
- **Settings / Help** — Studio configuration and current-system guidance.

## Current authoring track/cue types

- Mixed Lane
- Audio
- Relay
- MOSFET
- Pixel
- FX
- Trigger

Legacy DMX, generic Lighting and Prop clips can be preserved when importing older files but cannot be newly authored in Studio v4.

## Pixel FX library

Studio v4 ships with 25 pixel effects:

1. Solid
2. Fade
3. Pulse
4. Breathe
5. Flash
6. Strobe
7. Lightning
8. Flicker
9. Fire
10. Ember
11. Sparkle
12. Twinkle
13. Chase
14. Comet
15. Scanner
16. Meteor
17. Colour Wipe
18. Theatre Chase
19. Wave
20. Ripple
21. Rainbow
22. Confetti
23. Red / Blue
24. UV Flicker
25. Blackout

Pixel clips support:

- pixel line selection;
- named logical segments;
- normal start-pixel + length ranges;
- repeating marker groups such as pixel 0 of every 10-pixel emergency-sign block;
- primary/secondary colour;
- brightness, speed and fade parameters;
- blackout-at-end behaviour;
- browser visual preview.

Emergency-white is **not** an effect in this library. It is a locked P4 safety override across every pixel.

## `.shdo` v2

Studio v4 writes package version 2 and stamps the current architecture/runtime authority into the project. Compatible older projects are migrated before export, including translating older pixel `count` data into the new segment-length model.

What makes a file valid — the fields the firmware and Studio check before a show is accepted (`studio-package.js` `validateShdo()`; P4 `shdoCompile()` / persist path):

- schema `showduino-production-v2`, package format `showduino-production`, package version `2`;
- architecture `director-comms-p4-nodes`, runtime authority `esp32-p4-show-engine`, operator `esp32-s3-director`, transport `esp32-s3-comms-controller`, node addressing by logical device ID (never MAC addresses);
- safety block: runtime authority `esp32-p4-show-engine`, policy `firmware-authoritative`, emergency stops the timeline, overrides all pixels to white, requires manual clear, never auto-resumes, and cannot be disabled by a production;
- size: at most **48 KiB** of `.shdo` (`SHOWDUINO_SHDO_MAX_BYTES`) for the P4 persist/deploy path;
- cues: at most **512** compiled cues (`SHOWDUINO_SHDO_MAX_CUES`); each wire command at most **63 characters**;
- clip types the P4 compiles: audio, pixel, mosfet, lamp / lighting / fx, test, log. Relay and DMX are refused; trigger/sensor runtime is not implemented.

A file that fails any of these is rejected, not partially loaded.

## Validation

The repository includes `.github/workflows/studio-validate.yml`, which syntax-checks the Studio JavaScript, verifies referenced local assets exist, and checks key current-scope requirements when Studio changes are pushed or reviewed.
