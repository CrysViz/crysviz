// The examples catalogue: curated .crysviz sessions shipped in docs/examples/,
// listed by docs/examples/catalog.json (how to add one: docs/examples/README.md).
//
// Two ways in, one loader (openExample):
//   - the gallery (ui/ExamplesCatalog.js, opened from the Files window), and
//   - a `#example=<id>` link, read at start-up next to `#load-url=`
//     (io/FileURLLoader.js), so an example can be linked from slides or docs.
//
// An example opens exactly as the file would from Open: loadStructure, the
// .crysviz path, a new row in the Files list, selected, with the session's
// camera and styles. It joins the rows already there instead of replacing
// them. Like the start-up example it counts as nothing to lose until it is
// changed, so opening one does not arm the reload guard by itself
// (loadStructure's `example` option; ui/LeaveGuard.js).
//
// Paths in the manifest are relative to catalog.json, resolved against this
// module's URL, so the same files work on GitHub Pages, the desktop app's
// local server and the widget embed. The manifest is fetched on first use and
// kept; a failed fetch is not kept, so the next try fetches again.

import { setLoadStep, finishLoadProgress, nextPaint } from '../ui/BootProgress.js';
import { showLoadErrorModal } from '../ui/LoadErrorModal.js';

/** The manifest. Everything it names resolves against this URL. */
export const CATALOG_URL = new URL('../examples/catalog.json', import.meta.url).href;

/** An id is what `#example=<id>` names: lower-case, digits and dashes. */
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

/**
 * One example, as catalog.json lists it.
 * @typedef {object} ExampleEntry
 * @property {string} id           unique; the `#example=<id>` link
 * @property {string} title        the card's heading
 * @property {string} description  one line under it
 * @property {string} file         the .crysviz session, relative to catalog.json
 * @property {string} thumbnail    a 16:10 image (PNG, JPEG or WebP), relative to catalog.json
 * @property {string[]} [tags]     a few words, shown on the card
 * @property {string} [credit]     where the data comes from
 */

/** @type {Promise<ExampleEntry[]>|null} */
let catalogPromise = null;

/** A manifest path as a URL (relative to catalog.json). Throws for one
 *  that resolves outside docs/examples/: isSafeExamplePath screens the
 *  manifest, this checks what the URL parser actually made of it. */
export function exampleAssetUrl(path) {
  const url = new URL(path, CATALOG_URL);
  const dir = new URL('./', CATALOG_URL);
  if (url.origin !== dir.origin || !url.pathname.startsWith(dir.pathname)) {
    throw new Error(`Example path outside docs/examples/: ${path}`);
  }
  return url.href;
}

/** The row name an example gets: its file's own name, as Open would give. */
export function exampleFileName(entry) {
  return String(entry.file).split('/').pop() || `${entry.id}.crysviz`;
}

const isText = (v) => typeof v === 'string' && v.trim() !== '';

/** A manifest path the gallery may fetch: relative, below docs/examples/,
 *  made of plain name characters only (the README's naming rule). A
 *  whitelist, not a list of bad patterns: the URL parser decodes `%2e%2e`
 *  to `..` and drops tabs and newlines (`ht\ttps:`), so a pattern check on
 *  the raw text can be walked around. No `.` or `..` segment either. */
const SAFE_EXAMPLE_PATH = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;
export function isSafeExamplePath(path) {
  if (typeof path !== 'string' || !SAFE_EXAMPLE_PATH.test(path)) return false;
  return !path.split('/').some((segment) => segment === '..' || segment === '.');
}

/**
 * The manifest's entries that can be shown: a malformed one is left out with
 * a warning rather than taking the whole gallery down (the unit test
 * tools/unittest/examplescatalog.test.mjs keeps the shipped one clean).
 * @param {any} json the parsed catalog.json
 * @returns {ExampleEntry[]}
 */
export function validCatalogEntries(json) {
  const list = Array.isArray(json?.examples) ? json.examples : null;
  if (!list) throw new Error('catalog.json has no "examples" list.');
  /** @type {ExampleEntry[]} */
  const out = [];
  const seen = new Set();
  for (const e of list) {
    const ok = e && ID_RE.test(e.id) && !seen.has(e.id)
      && isText(e.title) && isSafeExamplePath(e.file) && isSafeExamplePath(e.thumbnail);
    if (!ok) {
      console.warn('Examples catalogue: skipping a malformed entry', e);
      continue;
    }
    seen.add(e.id);
    out.push({
      id: e.id,
      title: e.title.trim(),
      description: isText(e.description) ? e.description.trim() : '',
      file: e.file.trim(),
      thumbnail: e.thumbnail.trim(),
      tags: Array.isArray(e.tags) ? e.tags.filter(isText).map((t) => t.trim()) : [],
      credit: isText(e.credit) ? e.credit.trim() : '',
    });
  }
  return out;
}

/**
 * The catalogue's entries, fetched once.
 * @returns {Promise<ExampleEntry[]>}
 */
export function fetchExampleCatalog() {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const response = await fetch(CATALOG_URL, { credentials: 'omit' });
      if (!response.ok) throw new Error(`The examples list could not be fetched (HTTP ${response.status}).`);
      let json;
      try {
        json = await response.json();
      } catch {
        throw new Error('The examples list (catalog.json) is not valid JSON.');
      }
      return validCatalogEntries(json);
    })();
    // A failure is not cached: the gallery's Retry (or the next link) fetches again.
    catalogPromise.catch(() => { catalogPromise = null; });
  }
  return catalogPromise;
}

/** Thrown for an `#example=` id the catalogue does not list. */
class UnknownExampleError extends Error {}

/**
 * Open an example: fetch its session and load it as a new, selected row.
 * Failures are shown in the load-error dialog here (or by loadStructure,
 * for a session that does not apply), so callers only need the result.
 * @param {ExampleEntry|string} example an entry, or an id from a link
 * @returns {Promise<{ok: boolean, entry?: ExampleEntry, name?: string, data?: ArrayBuffer,
 *   cancelled?: boolean, error?: Error}>} ok: loaded (entry, the row's name and the
 *   file's bytes); otherwise cancelled at a prompt, or the error that was shown
 */
export async function openExample(example) {
  let entry = typeof example === 'string' ? null : example;
  /** @type {ArrayBuffer} */
  let data;
  try {
    setLoadStep(entry ? `Opening the example “${entry.title}”…` : 'Opening the example…', { fraction: 0.1 });
    await nextPaint();
    if (!entry) {
      const id = String(example).trim();
      const entries = await fetchExampleCatalog();
      entry = entries.find((e) => e.id === id) ?? null;
      if (!entry) {
        const known = entries.map((e) => e.id).join(', ');
        throw new UnknownExampleError(`${id ? `There is no example “${id}” in the examples catalogue.` : 'The link names no example.'}`
          + `${known ? ` The catalogue lists: ${known}.` : ''}`);
      }
    }
    const response = await fetch(exampleAssetUrl(entry.file), { credentials: 'omit' });
    if (!response.ok) throw new Error(`Could not fetch ${entry.file} (HTTP ${response.status}).`);
    data = await response.arrayBuffer();
  } catch (error) {
    finishLoadProgress();
    console.warn('Could not open the example:', error);
    if (error instanceof UnknownExampleError) {
      showLoadErrorModal({ title: 'Example not found', summary: error.message });
    } else {
      // The session or, for a link, the list of examples did not download.
      showLoadErrorModal({
        fileName: entry ? exampleFileName(entry) : '',
        title: 'This example could not be opened',
        summary: `${entry ? 'it' : 'The list of examples'} could not be downloaded. Check the connection and try again.`,
        message: error?.message,
      });
    }
    return { ok: false, error };
  }
  try {
    const name = exampleFileName(entry);
    // Imported here, not at the top: the viewer core imports this module's
    // caller (io/FileURLLoader.js), and the manifest helpers above stay
    // importable on their own (the unit test reads catalog.json with them).
    const { loadStructure } = await import('../core/crystal-viewer.js');
    const result = await loadStructure(data, name, false, '', { example: true });
    if (!result?.ok) return { ok: false, cancelled: !!result?.cancelled };
    return { ok: true, entry, name, data };
  } catch (error) {
    // loadStructure has shown the load-error dialog already.
    return { ok: false, error };
  }
}
