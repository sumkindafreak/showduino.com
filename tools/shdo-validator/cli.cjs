#!/usr/bin/env node
/* shdo-validate CLI — standalone .shdo validator (audit §11).
 *
 * Usage:
 *   node tools/shdo-validator/cli.cjs [--json] [--warnings-as-errors]
 *       [--expect <expectations.json>] [--quiet] [--no-cues] <file.shdo> [...]
 *
 * Exit codes (audit §11.2):
 *   0  every file is clean (or has warnings only, without --warnings-as-errors)
 *   1  warnings only, with --warnings-as-errors
 *   2  any file has an error, a file cannot be read, or an expectation mismatches
 *
 * --no-cues omits the simulated cue list from --json output (the summary
 * still carries the cue count). The firmware differential test uses it so a
 * whole-corpus run stays small.
 *
 * --expect <file> pins the known verdict of each corpus file so CI fails on
 * NEW problems instead of on already-known ones. The file maps a basename to
 * one of "clean" | "warnings" | "error", e.g.:
 *   { "first-audio-test.shdo": "clean", "time-machine-first-journey.shdo": "error" }
 * A file whose verdict differs from its expectation is reported and fails the run.
 *
 * --expect-only changes the exit code: the run exits 0 when every expectation
 * matches, even if some files have errors (the errors are the EXPECTED ones).
 * It exits 2 only on an expectation mismatch or an unreadable file. This is
 * the mode CI uses for the pinned supplied-production corpus.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { validateShdoText, VERSION, LIMITS } = require('./shdo-validate.cjs');

function usage() {
  console.log('shdo-validate ' + VERSION + ' — Showduino .shdo validator (audit §11, rules V01–V23)');
  console.log('Usage: node tools/shdo-validator/cli.cjs [--json] [--warnings-as-errors]');
  console.log('           [--expect <expectations.json>] [--quiet] <file.shdo> [...]');
  console.log('Exit: 0 clean · 1 warnings-only with --warnings-as-errors · 2 any error');
}

function main(argv) {
  const files = [];
  let json = false;
  let warningsAsErrors = false;
  let quiet = false;
  let noCues = false;
  let expectOnly = false;
  let expectPath = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') json = true;
    else if (arg === '--warnings-as-errors') warningsAsErrors = true;
    else if (arg === '--quiet') quiet = true;
    else if (arg === '--no-cues') noCues = true;
    else if (arg === '--expect-only') expectOnly = true;
    else if (arg === '--expect') {
      expectPath = argv[i + 1];
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      usage();
      return 0;
    } else if (arg.startsWith('--')) {
      console.error('Unknown option: ' + arg);
      usage();
      return 2;
    } else {
      files.push(arg);
    }
  }
  if (files.length === 0) {
    console.error('No .shdo file given.');
    usage();
    return 2;
  }

  let expectations = null;
  if (expectPath) {
    try {
      expectations = JSON.parse(fs.readFileSync(expectPath, 'utf8'));
    } catch (e) {
      console.error('Cannot read expectations file ' + expectPath + ': ' + e.message);
      return 2;
    }
  }

  let worst = 0;
  let mismatches = 0;
  let unreadable = 0;
  const results = [];
  for (const file of files) {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      console.error('FAIL ' + file + ': cannot read file: ' + e.message);
      worst = 2;
      unreadable += 1;
      results.push({ file, fileBytes: 0, valid: false, summary: { valid: false, errors: 1, warnings: 0, infos: 0, cues: 0, clips: 0, devices: 0 }, findings: [{ rule: 'V01', severity: 'CRITICAL', level: 'error', message: 'Cannot read file: ' + e.message, firmwareRef: '' }], errors: [], warnings: [], infos: [], cues: [] });
      continue;
    }
    const byteLength = Buffer.byteLength(text, 'utf8');
    const result = validateShdoText(text, { fileName: file, byteLength });
    results.push(result);
    if (!result.valid) worst = 2;
    else if (warningsAsErrors && result.summary.warnings > 0 && worst < 1) worst = 1;

    if (expectations) {
      const expected = expectations[path.basename(file)];
      if (expected !== undefined) {
        const verdict = !result.valid ? 'error' : (result.summary.warnings > 0 ? 'warnings' : 'clean');
        if (verdict !== expected) {
          console.error('EXPECTATION MISMATCH ' + file + ': validator says ' + verdict + ', expected ' + expected + '.');
          worst = 2;
          mismatches += 1;
          result.expectationMismatch = { expected, actual: verdict };
        }
      }
    }

    if (!json && !quiet) {
      const status = !result.valid ? 'FAIL' : (result.summary.warnings > 0 ? 'WARNING' : 'PASS');
      console.log(status + ' ' + file + ' — ' + result.summary.errors + ' errors, ' +
        result.summary.warnings + ' warnings, ' + result.summary.infos + ' infos, ' +
        result.summary.cues + ' cues, ' + result.summary.clips + ' clips, ' +
        result.summary.devices + ' devices, ' + result.fileBytes + ' bytes');
      for (const finding of result.findings) {
        console.log('  ' + finding.level.toUpperCase() + ' ' + finding.rule + ' ' +
          (finding.clipId ? '[' + finding.clipId + '] ' : '') + finding.message +
          (finding.firmwareRef ? ' (' + finding.firmwareRef + ')' : ''));
      }
    }
  }

  if (json) {
    console.log(JSON.stringify(results.map((r) => ({
      file: r.file,
      fileBytes: r.fileBytes,
      valid: r.valid,
      summary: r.summary,
      expectationMismatch: r.expectationMismatch || undefined,
      findings: r.findings,
      errors: r.errors,
      warnings: r.warnings,
      infos: r.infos,
      cues: noCues ? undefined : r.cues
    })), null, 2));
  }
  if (expectOnly) return (mismatches > 0 || unreadable > 0) ? 2 : 0;
  return worst;
}

if (require.main === module) {
  process.exit(main(process.argv.slice(2)));
}

module.exports = { main };
