// Settings ▸ Memory ▸ "Trajectory memory": how much memory a loaded
// trajectory's frames may take. A trajectory that would take more asks what to
// load — every n-th frame, the first frames that fit, or everything (this
// once, or raising the limit to fit) — before it is parsed where the reader
// can estimate it (.xyz), else right after (io/trajectoryLoadPlan.js).

import { getPanelPref, setPanelPref } from './panels/PanelManager.js';
import { choiceDialog } from './ConfirmModal.js';
import { setTrajectoryLoadPlanner, LOAD_ALL } from '../io/trajectoryLoadPlan.js';

export const TRAJECTORY_MEMORY_MIN_GIB = 0.5;
export const TRAJECTORY_MEMORY_MAX_GIB = 16;
export const TRAJECTORY_MEMORY_STEP_GIB = 0.5;
const GIB = 2 ** 30;

/** The limit in GiB (clamped, so a corrupted pref cannot disable it). */
export function trajectoryMemoryGiB() {
  const gib = Number(getPanelPref('trajectoryMemoryGiB'));
  return Math.min(TRAJECTORY_MEMORY_MAX_GIB, Math.max(TRAJECTORY_MEMORY_MIN_GIB, Number.isFinite(gib) && gib > 0 ? gib : 2));
}

function formatBytes(bytes) {
  return bytes >= GIB ? `${(bytes / GIB).toFixed(2)} GiB` : `${Math.max(1, Math.round(bytes / 2 ** 20))} MiB`;
}

const ordinal = (n) => {
  const rem = n % 100;
  if (rem >= 11 && rem <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};

/**
 * The planner: everything when it fits, else the user's choice.
 * @param {import('../io/trajectoryLoadPlan.js').TrajectoryEstimate} est
 * @returns {Promise<import('../io/trajectoryLoadPlan.js').TrajectoryPlan | null>}
 */
async function planLoad(est) {
  const limitGiB = trajectoryMemoryGiB();
  const budget = limitGiB * GIB;
  if (!(est.bytes > budget) || !(est.bytesPerFrame > 0)) return LOAD_ALL;
  const about = est.estimated ? 'about ' : '';
  const fit = Math.max(1, Math.min(est.frames, Math.floor(budget / est.bytesPerFrame)));
  const stride = Math.max(2, Math.ceil(est.frames / fit));
  const strideFrames = Math.ceil(est.frames / stride);
  const raiseGiB = Math.min(TRAJECTORY_MEMORY_MAX_GIB,
    Math.ceil(est.bytes / GIB / TRAJECTORY_MEMORY_STEP_GIB) * TRAJECTORY_MEMORY_STEP_GIB);
  const frames = (n) => `${n.toLocaleString()} frame${n === 1 ? '' : 's'}`;
  const choice = await choiceDialog(
    `"${est.fileName}" has ${about}${frames(est.frames)} of ${est.atoms.toLocaleString()} atoms: `
    + `${about}${formatBytes(est.bytes)} in memory, above the trajectory memory limit of ${limitGiB} GiB `
    + '(Settings ▸ Memory). What should be loaded?',
    {
      title: 'Trajectory above the memory limit',
      choices: [
        { value: 'stride', id: 'trajMemStride', label: `Every ${ordinal(stride)} frame`, description: `${about}${frames(strideFrames)}, ${formatBytes(strideFrames * est.bytesPerFrame)}` },
        { value: 'first', id: 'trajMemFirst', label: `The first ${frames(fit)}`, description: formatBytes(fit * est.bytesPerFrame) },
        { value: 'raise', id: 'trajMemRaise', label: `Everything, and raise the limit to ${raiseGiB} GiB`, description: `${about}${formatBytes(est.bytes)}` },
        { value: 'all', id: 'trajMemAll', label: 'Everything, this time', description: `${about}${formatBytes(est.bytes)}; the limit stays ${limitGiB} GiB` },
        { value: null, id: 'trajMemCancel', label: 'Cancel' },
      ],
      cancelValue: null,
    });
  if (choice === 'stride') return { stride, maxFrames: Infinity };
  if (choice === 'first') return { stride: 1, maxFrames: fit };
  if (choice === 'raise') {
    setPanelPref('trajectoryMemoryGiB', raiseGiB);
    document.dispatchEvent(new CustomEvent('crysviz:trajectory-memory-changed', { detail: { gib: raiseGiB } }));
    return LOAD_ALL;
  }
  if (choice === 'all') return LOAD_ALL;
  return null;
}

/**
 * Memory a saved MD or relaxation frame takes: its positions and forces
 * (2 × 3 doubles per atom, model/TrajectoryFrameStore.js) and about a
 * kilobyte for the cell, the stress, its plot values and the record. The
 * velocities are kept on the trajectory's last frame only.
 */
export function runFrameBytes(atoms) {
  return Math.max(0, atoms) * 48 + 1024;
}

/** Bytes a frame of an MD run takes in a file (io/diskFrameStore.js): positions and forces. */
function runFrameFileBytes(atoms) {
  return Math.max(0, atoms) * 48;
}

/**
 * The memory an MD run's frames would take against the trajectory memory
 * limit, without asking (MCP/Python run_md, host/commands.js): whether it
 * fits, the bytes, the limit, and the smallest save stride that fits (null
 * when none does).
 * @param {{ atoms: number, steps: number, saveStride: number, existingFrames?: number }} run
 * @returns {{ fits: boolean, bytes: number, limitGiB: number, fitStride: number | null }}
 */
export function checkRunMemory({ atoms, steps, saveStride, existingFrames = 1 }) {
  const limitGiB = trajectoryMemoryGiB();
  const budget = limitGiB * GIB;
  const perFrame = runFrameBytes(atoms);
  const bytes = (existingFrames + Math.floor(steps / saveStride) + 1) * perFrame;
  if (!(steps > 0) || !(atoms > 0) || bytes <= budget) return { fits: true, bytes, limitGiB, fitStride: saveStride };
  const room = Math.floor(budget / perFrame) - existingFrames - 1;
  const fitStride = room >= 1 ? Math.max(saveStride + 1, Math.ceil(steps / room)) : null;
  return { fits: false, bytes, limitGiB, fitStride: fitStride !== null && fitStride <= steps ? fitStride : null };
}

/**
 * Before an MD run: the frames it will save, held against the trajectory
 * memory limit (Settings ▸ Memory), as a file load is. Resolves to how to
 * run — the save stride (the one asked for when everything fits) and whether
 * the frames go to a file on disk (io/diskFrameStore.js) instead of memory —
 * or null when the user cancels.
 * @param {{ atoms: number, steps: number, saveStride: number, existingFrames?: number,
 *   onDisk?: boolean, diskFree?: number | null }} run
 *   existingFrames: frames the trajectory already has (Continue MD grows it);
 *   onDisk: they are in a file already (the run goes on there);
 *   diskFree: bytes the browser storage still has for this site (null: none
 *   to offer, e.g. no file storage here)
 * @returns {Promise<{ saveStride: number, disk: boolean } | null>}
 */
export async function planRunMemory({ atoms, steps, saveStride, existingFrames = 1, onDisk = false, diskFree = null }) {
  const limitGiB = trajectoryMemoryGiB();
  const budget = limitGiB * GIB;
  const perFrame = runFrameBytes(atoms);
  const framesFor = (stride) => Math.floor(steps / stride) + 1;
  const bytesFor = (stride) => (existingFrames + framesFor(stride)) * perFrame;
  const fileBytes = (existingFrames + framesFor(saveStride)) * runFrameFileBytes(atoms);
  if (onDisk) return { saveStride, disk: true };
  if (!(steps > 0) || !(atoms > 0) || bytesFor(saveStride) <= budget) return { saveStride, disk: false };
  const room = Math.floor(budget / perFrame) - existingFrames - 1;
  const fitStride = room >= 1 ? Math.max(saveStride + 1, Math.ceil(steps / room)) : null;
  const raiseGiB = Math.min(TRAJECTORY_MEMORY_MAX_GIB,
    Math.ceil(bytesFor(saveStride) / GIB / TRAJECTORY_MEMORY_STEP_GIB) * TRAJECTORY_MEMORY_STEP_GIB);
  const frames = (n) => `${n.toLocaleString()} frame${n === 1 ? '' : 's'}`;
  const choices = [];
  // Room on disk with a margin: the browser's estimate is approximate.
  if (Number.isFinite(diskFree) && diskFree > fileBytes * 1.2) {
    choices.push({
      value: 'disk', id: 'runMemDisk', label: 'Keep the frames on disk',
      description: `about ${formatBytes(fileBytes)} in the browser's file storage on this device `
        + `(${formatBytes(diskFree)} free), read back as you look at them; memory keeps a few kB a frame`,
    });
  }
  if (fitStride !== null && fitStride <= steps) {
    choices.push({
      value: 'stride', id: 'runMemStride', label: `Save every ${ordinal(fitStride)} step`,
      description: `${frames(framesFor(fitStride))}, about ${formatBytes(bytesFor(fitStride))}`,
    });
  }
  if (bytesFor(saveStride) <= TRAJECTORY_MEMORY_MAX_GIB * GIB) {
    choices.push({
      value: 'raise', id: 'runMemRaise', label: `Save every ${ordinal(saveStride)} step, and raise the limit to ${raiseGiB} GiB`,
      description: `about ${formatBytes(bytesFor(saveStride))}`,
    });
  }
  choices.push(
    { value: 'all', id: 'runMemAll', label: `Save every ${ordinal(saveStride)} step, this time`, description: `about ${formatBytes(bytesFor(saveStride))}; the limit stays ${limitGiB} GiB` },
    { value: null, id: 'runMemCancel', label: 'Cancel' },
  );
  const choice = await choiceDialog(
    `Saving every ${ordinal(saveStride)} of ${steps.toLocaleString()} steps keeps ${frames(framesFor(saveStride))} of `
    + `${atoms.toLocaleString()} atoms${existingFrames > 1 ? ` (with the ${frames(existingFrames)} the trajectory has)` : ''}: `
    + `about ${formatBytes(bytesFor(saveStride))} in memory, above the trajectory memory limit of ${limitGiB} GiB `
    + '(Settings ▸ Memory). A tab that runs out of memory loses everything in it.',
    { title: 'MD run above the memory limit', choices, cancelValue: null });
  if (choice === 'disk') return { saveStride, disk: true };
  if (choice === 'stride') return { saveStride: /** @type {number} */ (fitStride), disk: false };
  if (choice === 'raise') {
    setPanelPref('trajectoryMemoryGiB', raiseGiB);
    document.dispatchEvent(new CustomEvent('crysviz:trajectory-memory-changed', { detail: { gib: raiseGiB } }));
    return { saveStride, disk: false };
  }
  if (choice === 'all') return { saveStride, disk: false };
  return null;
}

/** Register the planner (the full app; embeds load everything). */
export function installTrajectoryMemoryLimit() {
  setTrajectoryLoadPlanner(planLoad);
}
