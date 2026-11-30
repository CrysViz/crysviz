// The examples catalogue as shipped (docs/examples/, io/ExampleCatalog.js):
// a manifest the app reads without dropping an entry, every file it names
// present, every session one the app opens as a CrysViz session, and small
// enough to serve from GitHub Pages. docs/examples/README.md says how to add
// an example; this is what catches a step that was missed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CATALOG_URL, exampleAssetUrl, validCatalogEntries, isSafeExamplePath } from '../../docs/io/ExampleCatalog.js';
import { detectFormat, headOf } from '../../docs/io/formats.js';

const REQUIRED = ['id', 'title', 'description', 'file', 'thumbnail'];
// A session is fetched whole when its card is clicked; the README asks for
// well under this.
const MAX_SESSION_BYTES = 512 * 1024;
const MAX_THUMBNAIL_BYTES = 150 * 1024;

const catalogPath = fileURLToPath(CATALOG_URL);
const assetPath = (p) => fileURLToPath(exampleAssetUrl(p));

/** @type {any} */
let manifest;

test('catalog.json is valid JSON with an "examples" list', () => {
  manifest = JSON.parse(readFileSync(catalogPath, 'utf8'));
  assert.ok(Array.isArray(manifest.examples), 'examples must be an array');
  assert.ok(manifest.examples.length > 0, 'the catalogue is empty');
});

test('every entry has the required fields, as non-empty text', () => {
  for (const [i, e] of manifest.examples.entries()) {
    for (const key of REQUIRED) {
      assert.equal(typeof e[key], 'string', `entry ${i} (${e.id}): ${key} must be a string`);
      assert.ok(e[key].trim(), `entry ${i} (${e.id}): ${key} is empty`);
    }
    assert.match(e.id, /^[a-z0-9][a-z0-9-]*$/, `entry ${i}: id "${e.id}" must be lower-case letters, digits and dashes (it goes in #example=<id>)`);
    if (e.tags !== undefined) assert.ok(Array.isArray(e.tags) && e.tags.every((t) => typeof t === 'string'), `${e.id}: tags must be a list of strings`);
    if (e.credit !== undefined) assert.equal(typeof e.credit, 'string', `${e.id}: credit must be a string`);
    assert.ok(!e.description.includes('\n'), `${e.id}: the description is one line`);
  }
});

test('ids are unique', () => {
  const ids = manifest.examples.map((e) => e.id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test('the app keeps every entry (none is skipped as malformed)', () => {
  assert.equal(validCatalogEntries(manifest).length, manifest.examples.length);
});

test('every referenced file and thumbnail exists inside docs/examples/', () => {
  const root = fileURLToPath(new URL('./', CATALOG_URL));
  for (const e of manifest.examples) {
    for (const key of ['file', 'thumbnail']) {
      const p = assetPath(e[key]);
      assert.ok(p.startsWith(root), `${e.id}: ${key} "${e[key]}" points outside docs/examples/`);
      assert.ok(existsSync(p), `${e.id}: ${key} "${e[key]}" does not exist`);
    }
  }
});

test('every thumbnail is a small PNG, JPEG or WebP image', () => {
  for (const e of manifest.examples) {
    const p = assetPath(e.thumbnail);
    const b = readFileSync(p);
    const png = b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const jpeg = b[0] === 0xff && b[1] === 0xd8;
    const webp = b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP';
    assert.ok(png || jpeg || webp, `${e.id}: ${e.thumbnail} is not a PNG, JPEG or WebP`);
    assert.ok(statSync(p).size <= MAX_THUMBNAIL_BYTES, `${e.id}: ${e.thumbnail} is over ${MAX_THUMBNAIL_BYTES / 1024} KiB`);
  }
});

test('every session is a CrysViz session the app recognises', () => {
  for (const e of manifest.examples) {
    const p = assetPath(e.file);
    const bytes = new Uint8Array(readFileSync(p));
    // Detected from the contents, as for any opened file (io/formats.js): a
    // neutral name, so the .crysviz extension cannot be what decides it.
    const format = detectFormat({ fileName: 'download', head: headOf(bytes) });
    assert.equal(format.id, 'crysviz', `${e.id}: ${e.file} is not detected as a CrysViz session`);
    const state = JSON.parse(new TextDecoder().decode(bytes));
    assert.equal(state.format, 'crysviz', `${e.id}: "format" must be "crysviz"`);
    assert.match(String(state.version), /^2/, `${e.id}: the session's version is not one the app reads (2.x)`);
    const frames = Array.isArray(state.frames) ? state.frames : (state.structure ? [state.structure] : []);
    assert.ok(frames.length > 0, `${e.id}: the session holds no structure`);
    const f = frames[Math.min(state.selectedFrameIndex ?? 0, frames.length - 1)];
    assert.ok(Array.isArray(f.elements) && f.elements.length > 0, `${e.id}: the shown frame has no atoms`);
    assert.equal(f.positions?.length, f.elements.length, `${e.id}: positions and elements differ in length`);
    assert.ok(statSync(p).size <= MAX_SESSION_BYTES, `${e.id}: ${e.file} is over ${MAX_SESSION_BYTES / 1024} KiB`);
  }
});

// A contributed catalog.json must not make the gallery fetch from anywhere but
// docs/examples/. The URL parser decodes %2e and drops tabs and newlines, so
// these are what a raw-text pattern check let through.
test('manifest paths that would leave docs/examples/ are refused', () => {
  const hostile = [
    '../secret.crysviz', './x.crysviz', '/abs.crysviz', 'a/../../b.crysviz', 'a\\b.crysviz',
    '%2e%2e/%2e%2e/secret.crysviz', '.%2E/x', '..\t/x', 'ht\ttps://evil.com/a', 'https://evil.com/a.crysviz',
    '//evil.com/a.crysviz', 'data:text/plain,x', 'javascript:alert(1)', ' x.crysviz', 'x.crysviz\n', '', null,
  ];
  for (const p of hostile) assert.equal(isSafeExamplePath(p), false, `accepted ${JSON.stringify(p)}`);
  for (const p of ['Si-vibration.crysviz', 'thumbnails/si-vibration.webp', 'a_b.c-d/e.webp']) {
    assert.equal(isSafeExamplePath(p), true, `refused ${p}`);
  }
  for (const p of ['%2e%2e/%2e%2e/secret.crysviz', 'https://evil.com/a', '//evil.com/a']) {
    assert.throws(() => exampleAssetUrl(p), /outside docs\/examples/, `resolved ${p}`);
  }
});
