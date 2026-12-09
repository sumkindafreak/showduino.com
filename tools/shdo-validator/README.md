# Standalone `.shdo` validator

A dependency-free validator for Showduino `.shdo` production files, built
for audit §11 (rules V01–V23). It answers one question: **will the P4
Show Engine accept this file, and will the show do what the author
intended?**

It mirrors the real firmware compiler (`shdoCompile()` in
`protocol/showduino_shdo.h`) exactly — same JSON reader rules, same string
buffers, same cue simulation — so its verdicts agree with the compiler.
The firmware repo proves that continuously: its differential test
(`tools/production-tests/shdo_validator_diff.cjs`) runs this validator
against `shdo_compile_cli` over the whole corpus (40 files) and fails the
build on any disagreement in error verdicts or, for accepted files, exact
cue counts.

## Run it

```sh
# One file, human-readable verdicts:
node tools/shdo-validator/cli.cjs my-show.shdo

# Machine-readable JSON (one result object per file):
node tools/shdo-validator/cli.cjs --json my-show.shdo

# Warnings fail the run too:
node tools/shdo-validator/cli.cjs --warnings-as-errors my-show.shdo

# The supplied productions, with their known verdicts pinned (CI mode):
node tools/shdo-validator/cli.cjs --expect-only \
  --expect tools/shdo-validator/corpus-expectations.json tests/fixtures/*.shdo
```

Exit codes: **0** clean (or warnings-only without `--warnings-as-errors`),
**1** warnings-only with `--warnings-as-errors`, **2** any error, an
unreadable file, or an expectation mismatch. `--expect-only` exits 0 when
every expectation matches, even if some files have (expected) errors —
that is the mode CI uses for the pinned corpus.

An **error** means the P4 refuses the file. A **warning** means the file
compiles but the show will not do what the author intended. An **info** is
a note (an ignored section, a raw command that bypasses typed compilation).

## Use it as a library

```js
const v = require('./tools/shdo-validator/shdo-validate.cjs');
const result = v.validateShdoText(text, { fileName: 'my-show.shdo' });
// result.valid, result.summary {errors, warnings, infos, cues, clips, devices},
// result.findings [{rule, severity, level, clipId?, deviceId?, message, firmwareRef}],
// result.cues [{timeMs, type, command, clipId, clipIndex}] — empty when the
// file has errors, because the P4 compiles all-or-nothing.
// Or pass a parsed object: v.validateShdoDocument(doc, options).
```

The module is UMD: `require` in Node, `window.ShdoValidator` in a browser.
No dependencies, no file I/O inside the core — the CLI is the only part
that touches the filesystem.

## Rules V01–V23

| Rule | Severity | What it checks |
| ---- | -------- | -------------- |
| V01 | CRITICAL | Single JSON object, no trailing data, ≤48 KiB, nesting ≤10 in skipped values |
| V02 | CRITICAL | `schema` is `showduino-production-v2`; `package.version` absent or 2; `package.format` (warning — the P4 never reads it) |
| V03 | CRITICAL | `project.id` + `project.name` present, valid ID, field byte caps |
| V04 | CRITICAL | Safety block present and exact (policy, `productionCannotDisable`, `autoResume: false`, `requiresManualClear`, `stopTimeline`, `pixelOverride: "all-white"`); no MOSFET clip with `safeOff: false` |
| V05 | CRITICAL | `architecture.runtimeAuthority` / `transport` rules (no obsolete C3/SUE/C6 transport) |
| V06 | CRITICAL | Every clip type is supported (`pixel, audio, mosfet, lamp, lighting, fx, test, log`) or a raw command from the allowlist; `dmx`/`relay`/`trigger` refused; raw `ESTOP:` refused |
| V07 | CRITICAL | Every enabled non-`test`/`log` clip names a declared device whose `binding.route` matches the clip type |
| V08 | CRITICAL | Counts: ≤32 devices, ≤512 clips, ≤512 compiled cues, non-empty timeline |
| V09 | CRITICAL | Every generated command <64 chars (audio file ≤47 chars); audio path rules; ambience files must be lowercase `.wav` under `/showduino/audio/ambience/` |
| V10 | CRITICAL | Typed params: u32 integers, JSON booleans, string buffers, readable escapes only (`\" \\ \/ \n \r \t`), parsed-object keys ≤31 bytes |
| V11 | CRITICAL | Node-ID formats (MOSFET `MOSFET-<1..8>`, lamp `LAMP-<1..4 digits>`, pixel node ID ≤12 chars); `startPixel+count` within the declared pixel region (binding `pixelCount` only — see below) |
| V12 | CRITICAL | MOSFET channel 1–4; mode `hold`/`pulse`/`fade` (`pwm` rewritten to `hold` — warn); timings within 1–600000 ms |
| V13 | HIGH | Pixel slot allocation simulated exactly as firmware (time-aware, 16 slots, named segment if free else lowest free, `durationMs: 0` holds forever, `DURATION:0` reset on reuse) |
| V14 | HIGH | Duplicate clip / device IDs (the P4 does not check this; the runtime parser does) |
| V15 | HIGH | Conflicting outputs at the same time (audio overlap, MOSFET end-OFF, lamp double-IGNITE) |
| V16 | HIGH | Unsafe held states (duration 0 with no later OFF/STOP/EXTINGUISH; loop with no duration; `blackoutAtEnd` with no duration) |
| V17 | HIGH | Unreachable / dead cues (disabled, empty type, unreferenced by any scene, no scenes at all) |
| V18 | MEDIUM | Production duration vs max cue end time (Studio-level warning only — `shdoCompile()` never reads `project.duration`) |
| V19 | MEDIUM | Silent-clamp audit: reports the value the firmware actually uses for out-of-range numeric params; volume >100 is an **error** (the firmware refuses it) |
| V20 | MEDIUM | Effect tokens are in the firmware vocabulary (pixel: error; lamp: error) |
| V21 | MEDIUM | Audio polyphony: >1 audio clip starting at the same millisecond |
| V22 | LOW | Raw command clips use allowed prefixes only (info) |
| V23 | LOW | Firmware-ignored sections (`tracks`, `assets`, `markers`, `compatibility`, `metadata`) and scene-membership mismatches (info) |

### Where the validator disagrees with audit §11.2

The audit's §11.2 table was written against the pre-HIGHs firmware
(94080bb). This validator follows the firmware at the branch it was built
against (see `limits.json`, `generatedFrom.commit`). Where they differ,
the firmware wins:

- **V04** — a missing or weak safety block is an **error**, not a warning:
  the firmware now requires the safety block (AUD-F12).
- **V19** — audio volume >100 is an **error**, not a silent clamp: the
  firmware refuses it (AUD-F24).
- **V20** — an unknown pixel effect is an **error**, not a warning: the
  firmware refuses it.
- **V02** — a wrong `package.format` is a **warning**: the firmware never
  reads it.
- **V11** — a bad lamp node ID is a **warning**: the firmware falls back
  to a silent broadcast.
- **V14** — duplicate IDs are **warnings**: the firmware never checks them
  in `shdoCompile()`.
- **V15** — audio overlap is a **warning**: the per-clip STOP + end-STOP
  suppression mean the earlier clip is cut short, but the file compiles.
- **Pulse clips** — audit §3.4 said "pulse adds no end cue". The code
  disagrees at 94080bb and at this branch: a pulse clip with
  `durationMs > 0` also emits `OUT:n:OFF` at `start+duration`. The
  differential test caught it (time-machine compiles to 392 cues, not
  the audit's 402).
- **`SHOWDUINO_SHDO_TYPE_MAX` (12)** is the compiled cue's type buffer,
  not the clip/device type buffer (`char type[24]` in `ShdoClip` /
  `ShdoDevice`). Confusing the two made an early version of this validator
  reject `p4-pixel-line` device types; the differential test caught it.
- **Pixel region** — `pixelCount`/`pixelStart` are only read **inside**
  `binding`. Device-level values are skipped by the P4 (AUD-C06: Studio
  writes them at device level). A Studio export's device-level
  `pixelCount` therefore does **not** bound the V11 range check. The
  fixture `v11-pixel-range-device-level-ignored.shdo` pins this.
- **The 17-pixel-clips fixture** — `website-17-pixel-clips.shdo` uses
  explicit `segment: 0` on all 17 clips (named, sequential), so it
  compiles fine. The audit's "17 auto clips refused" case is about clips
  with **no** segment (auto allocation); see `v13-seventeen-auto-pixel.shdo`.

## Limits table — generated, not hand-pinned

`LIMITS` (the byte caps, counts and FX vocabularies the rules enforce) is
generated from the firmware headers, so it cannot go stale the way the
audit's hand-pinned table did (AUD-C06):

```sh
# Regenerate limits.json + the GENERATED blocks in shdo-validate.cjs:
node tools/shdo-validator/generate-limits.mjs --firmware-root <new_showduino checkout>

# Fail if the table has drifted from the headers (runs in CI):
node tools/shdo-validator/generate-limits.mjs --firmware-root <checkout> --check
```

`limits.json` records the firmware commit it was generated from. If the
firmware changes a limit, the table (and the validator's verdicts) change
with it — re-run the generator and the differential test together.

## Tests

```sh
node tests/shdo-validator.test.cjs
```

75 rule fixtures live in `tests/fixtures/shdo-validator/` (one minimal
failing file per rule, plus boundary twins that must pass), generated by
`tools/shdo-validator/fixtures/generate-fixtures.cjs` — re-running it must
reproduce them byte-for-byte. The test pins every fixture's error /
warning / info rules and cue count, asserts every rule V01–V23 is covered,
pins the five supplied productions (first-audio / all-nodes / audio-dual
clean; time-machine V01 size error; canonical V07 missing-device error),
and checks the CLI exit codes and `--json` / `--expect` behaviour.

The supplied productions in `tests/fixtures/` are verbatim copies. Against
audit §9: first-audio, all-nodes and audio-dual are clean (the audit's
lamp-timing, estop-name and loop-gap warnings need node-runtime timing,
name-vs-params semantics or the real audio file, which no V-rule can see);
time-machine's 11 audit warnings left with the 11 recovery clips removed
by AUD-F20, and it now fails only on the V01 size rule (50,978 bytes
pretty-printed; 32,258 compact, which fits); the canonical fixture fails
on V07, matching audit §9.5.

## How to add a rule

1. Add the rule to `RULES` in `shdo-validate.cjs` (severity + title) and
   to this README's table.
2. Implement it where it belongs: document-level checks in
   `checkDocument()`, per-clip simulation in `simulate()`, cross-clip
   analysis in `checkAnalysis()`. Every finding needs a `firmwareRef`
   naming the firmware function or header line it mirrors — an error-level
   finding must be an exact firmware refusal, so the differential test can
   hold it to account.
3. If the rule needs a new limit, add it to the generator
   (`generate-limits.mjs`) first, re-run it, and use `LIMITS.<name>` — never
   a hardcoded number.
4. Add a failing fixture (and a boundary twin that passes) in
   `tools/shdo-validator/fixtures/generate-fixtures.cjs`, re-run it, and
   pin the fixture's rules in `tests/shdo-validator.test.cjs`.
5. Run the full website suite (`node tests/*.test.cjs`) and the firmware
   differential test (`bash tools/production-tests/run_tests.sh` in the
   firmware repo) before committing.

## What this is not

- **Not a bench test.** It proves a file compiles on the P4's compiler; it
  cannot prove the show works on hardware (audio actually plays, MOSFETs
  switch, emergency stops the show). Audit §12 bench tests still apply.
- **Not the RAM-deploy path.** The validator checks the persist path
  (`shdoCompile`, ≤48 KiB). The narrower RAM-deploy path (AUD-H10, Time
  Machine ambience) is a separate constraint, owned elsewhere.
- **Not Studio integration.** Calling the validator on Export / Deploy /
  Import, and vendoring it into the S3 overlay, are follow-ups. Studio's
  existing `validateShdo()` checks still run in the browser.
