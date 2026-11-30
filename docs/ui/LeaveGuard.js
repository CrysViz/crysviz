// Reload guard: loaded structures live only in this page's memory — nothing
// saves them in the browser — so a stray Cmd+R / Ctrl+R / F5 throws them all
// away. Two layers, armed only while there is something to lose (any structure
// beyond the untouched demo the app loads at start-up — the demo itself once
// it was changed: coloured, measured, edited, tiled, given arrows or planes;
// state/exampleSignature.js):
//
//   - Keyboard reloads (Cmd/Ctrl+R, Cmd/Ctrl+Shift+R, F5, Ctrl+F5) are caught
//     before the browser acts on them and answered with CrysViz's own dialog,
//     which can say what is at stake. "Stay" is the focused default and what
//     Escape means, so a second stray key never reloads.
//   - Everything else that leaves the page (the toolbar reload button, closing
//     the tab, typing a URL) gets the browser's own "Leave site?" prompt via
//     beforeunload. Browsers do not let a page word that prompt. Not armed
//     inside the desktop app's window (pywebview), whose closing it must not
//     get in the way of.
//
// Settings ▸ Warnings ▸ "Disable reload warning" switches both off.
//
// With Settings ▸ Storage ▸ "Keep structures after reload" on
// (ui/KeepStructures.js), a reload loses only what is not stored yet: the
// guard stays off while everything is stored, a keyboard reload stores what
// is waiting and then goes ahead, and the dialog names only the structures
// that would still be lost (too large to keep, a run still going on).

import { structureShip } from '../state/store.js';
import { choiceDialog } from './ConfirmModal.js';
import { getPanelPref } from './panels/PanelManager.js';
import { exampleSignature } from '../state/exampleSignature.js';
import { keepStatus, keptCoversEverything, flushKept } from '../state/keepState.js';
import { isExperimentalMode } from '../debug/experimentalMode.js';

let leaving = false; // set once the user chose to reload: let it through
let dialogOpen = false;
let flushing = false;

/** A structure a reload would lose: anything loaded, pasted, built or run —
 *  and the start-up demo (crystal-viewer.js loadStructure(..., isDefault):
 *  isBootDefault) once it differs from how it loaded (bootSignature). */
export function structureAtStake(c) {
  if (!c) return false;
  if (!c.isBootDefault) return true;
  return c.bootSignature != null && exampleSignature(c) !== c.bootSignature;
}

/** Is there anything a reload would lose? */
export function hasStructuresToLose() {
  return (structureShip.container || []).some(structureAtStake);
}

/** Keeping is on and works: only what it has not stored is at stake. */
function keeping() {
  return keepStatus.enabled && keepStatus.available === true;
}

function armed() {
  return !leaving && !getPanelPref('hideLeaveWarning') && hasStructuresToLose() && !keptCoversEverything();
}

/** What a reload loses, in words, or null for nothing. */
function lossText() {
  if (keeping()) {
    const lost = keepStatus.unsaved;
    if (!lost.length) return null;
    return `${lost.length === 1 ? 'One structure is' : `${lost.length} structures are`} not kept in this browser as `
      + `${lost.length === 1 ? 'it is' : 'they are'} now: ${lost.map((r) => `${r.name} (${r.reason})`).join('; ')}. `
      + 'The other structures come back after the reload.';
  }
  const n = (structureShip.container || []).filter(structureAtStake).length;
  if (!n) return null;
  // Keep structures is experimental (?experimental): without the flag there
  // is no such switch to point to.
  if (!isExperimentalMode()) {
    return `${n === 1 ? 'The loaded structure' : `All ${n} loaded structures`} will be lost: CrysViz does not save structures in the browser. `
      + 'To keep them, download them first (Files ▸ Download ▸ CrysViz keeps everything in one file).';
  }
  return `${n === 1 ? 'The loaded structure' : `All ${n} loaded structures`} will be lost: CrysViz does not save structures `
    + 'in the browser unless Settings ▸ Storage ▸ Keep structures after reload is on. To keep them, download them first '
    + '(Files ▸ Download ▸ CrysViz keeps everything in one file) or turn that on.';
}

function isReloadKey(e) {
  if (e.key === 'F5') return true;
  return (e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyR' || e.key?.toLowerCase() === 'r');
}

async function confirmReload() {
  const message = lossText();
  if (!message) {
    leaving = true;
    window.location.reload();
    return;
  }
  dialogOpen = true;
  const choice = await choiceDialog(message,
    {
      title: 'Reload CrysViz?',
      choices: [
        { value: 'stay', label: 'Stay', id: 'leaveGuardStay' },
        { value: 'reload', label: 'Reload and lose them', id: 'leaveGuardReload' },
      ],
      cancelValue: 'stay',
    },
  );
  dialogOpen = false;
  if (choice === 'reload') {
    leaving = true;
    window.location.reload();
  }
}

/**
 * Ask before a reload the app itself needs (switching multi-threaded PET-MAD
 * on or off: host/coi.js). Unlike a stray Cmd+R this is asked even with only
 * the start-up demo loaded: a reload also stops calculations still running
 * and drops results nobody downloaded. It is asked even with Settings ▸
 * Warnings ▸ "Disable reload warning" on: that switch silences the guard
 * against reloads by accident, and this one is a click whose reload is easy
 * to miss. Cancel is the focused default and what Escape means. Answering
 * "Reload" lets the reload through without the browser's own "Leave site?"
 * prompt on top; a caller whose reload then does not happen calls
 * reloadAbandoned().
 * @param {string} action what reloads, e.g. "Turning multi-threading on"
 * @returns {Promise<boolean>} true to go ahead with the reload
 */
export async function confirmAppReload(action) {
  const lost = [];
  if (keeping()) {
    await flushKept();
    const unsaved = keepStatus.unsaved;
    if (unsaved.length) lost.push(`structures not kept as they are now: ${unsaved.map((r) => `${r.name} (${r.reason})`).join('; ')}`);
  } else {
    const n = (structureShip.container || []).filter(structureAtStake).length;
    if (n > 0) {
      lost.push(`${n === 1 ? 'the loaded structure' : `all ${n} loaded structures`} `
        + '(to keep them, download them first: Files ▸ Download ▸ CrysViz keeps everything in one file'
        + (isExperimentalMode() ? ', or turn on Settings ▸ Storage ▸ Keep structures after reload)' : ')'));
    }
  }
  lost.push('relaxations, MD runs, scans and benchmarks still running');
  lost.push('results not downloaded: plots, benchmark tables, the loaded potential model');
  dialogOpen = true;
  const choice = await choiceDialog(
    `${action} reloads CrysViz. Everything held only in this page is lost:`,
    {
      title: 'Reload CrysViz?',
      detail: lost.map((line) => `• ${line}`).join('\n'),
      choices: [
        { value: 'cancel', label: 'Cancel', id: 'appReloadCancel' },
        { value: 'reload', label: 'Reload', id: 'appReloadOk' },
      ],
      cancelValue: 'cancel',
    },
  );
  dialogOpen = false;
  if (choice !== 'reload') return false;
  leaving = true;
  return true;
}

/** The reload confirmAppReload() let through did not happen: guard again. */
export function reloadAbandoned() {
  leaving = false;
}

/** Wire the guard. Full app only (fullApp.js). */
export function initLeaveGuard() {
  // Capture phase on window: ahead of every other key handler.
  window.addEventListener('keydown', (e) => {
    if (!isReloadKey(e) || leaving) return;
    // Keeping: always store what is waiting first (the last edit may be
    // younger than the last check), then reload; ask only about what still
    // is not kept. Also with nothing left to lose while the kept list is not
    // written as it is now: every row just deleted came back after the
    // reload otherwise.
    const keep = keeping() && (hasStructuresToLose() || !keepStatus.inSync);
    if (!keep && !armed()) return;
    e.preventDefault();
    e.stopPropagation();
    if (dialogOpen || flushing) return;
    if (!keep) {
      confirmReload();
      return;
    }
    flushing = true;
    flushKept().catch(() => {}).finally(() => {
      flushing = false;
      if (getPanelPref('hideLeaveWarning')) {
        leaving = true;
        window.location.reload();
      } else {
        confirmReload();
      }
    });
  }, true);

  window.addEventListener('beforeunload', (e) => {
    if (!armed() || window.pywebview) return;
    e.preventDefault();
    e.returnValue = ''; // older browsers need it set to show the prompt
  });
}
