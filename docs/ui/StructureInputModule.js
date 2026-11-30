
import { StructureContainer } from '../model/index.js';
import { readPOSCAR } from '../io/ReadPOSCARModule.js';
import { geometryFingerprint } from '../io/share/shareCodec.js';
import { FileSource } from '../io/FileSource.js';
const tableBody = document.querySelector("#objectTable tbody");
import {fileBrowser,structureShip,general} from '../state/store.js';
import {createRow,selectLastAddedRow} from './FileBrowswerPanel.js';
import { restoreStructurePrefs } from '../state/structurePrefs.js';
import { seedContainerSizes } from './SizePrefs.js';
import {
  transpose3x3,
  invert3x3,
  multiplyMatVec,
  normalizeFractional,
  latticeFromCell,
  cartToFractional,
} from '../math/index.js';
import {
  fetchAlexandriaStructure,
  fetchOptimadeStructure,
  isOptimadeStructureUrl,
  normalizeAlexandriaId,
} from '../io/OptimadeModule.js';

export {
  transpose3x3,
  invert3x3,
  multiplyMatVec,
  normalizeFractional,
  latticeFromCell,
  cartToFractional,
};




export  function parsePOSCAR(content, fileName, options = undefined) {
  const structure = readPOSCAR(content, fileName);
  return initializeWithPOSCAR(structure, fileName, options);
}

export function initializeWithPOSCAR(structure, fileName, options = undefined) {
  const container = new StructureContainer({
    fileName: fileName,
    structures: [structure],
  });

  return initializeUIOnLoad(container, options);
}





// export async function parseCIF(content) {
//   const result = parseCifFallback(content);
//   return result;
// }
//




export function isLikelyCIFContent(content) {
  if (!content || typeof content !== 'string') return false;
  const trimmed = content.trim();
  if (!trimmed) return false;
  if (/^\s*data_/i.test(trimmed)) return true;
  if (/_cell_(length|angle)_[abc]/i.test(trimmed)) return true;
  if (/_symmetry_space_group_name_h-m/i.test(trimmed)) return true;
  return false;
}

export function isLikelyOUTCARContent(content) {
  if (!content || typeof content !== 'string') return false;
  const trimmed = content.trim();
  if (!trimmed) return false;
  if (/Startparameter/i.test(trimmed)) return true;
  if (/Iteration:/i.test(trimmed)) return true;
  return false;
}

/**
 * Register a loaded container with the file browser and select it — every
 * load path funnels through here.
 * @param {any} structureContainer
 * @param {{ restoreStoredPrefs?: boolean }} [options] restoreStoredPrefs
 *   (default: general.restoreStoredPrefs, true in the full app) re-applies
 *   the per-structure preferences saved for this same file in an earlier
 *   session — per-atom user colours (utils/ColorModule.js), focus regions
 *   (render/FocusRegionModule.js) and every other field registered with
 *   state/structurePrefs.js, all stored by structure content there. A
 *   share-URL / .crysviz load passes false: that
 *   state is a complete snapshot and must not have stored preferences mixed
 *   in underneath it. Widget mode flips the store default to false at boot
 *   (host/early.js) unless the embed URL carries `prefs=1`.
 */
export function initializeUIOnLoad(structureContainer, { restoreStoredPrefs = general.restoreStoredPrefs } = {}) {
  // (No console.log of the container or the file text: with DevTools open the
  // console keeps every logged object alive, i.e. every loaded trajectory and
  // the full text of every loaded file, even after its row is deleted.)
  const fileName = structureContainer.fileName;
  const structures = structureContainer.structures;

  const traj = structures.length;
  const step = traj;
  const row = createRow({ name: fileName, traj, step });
  tableBody.appendChild(row);
  fileBrowser.fileData.push({ idx: -1, name: fileName, traj, step });

  // 'beforeSelect' fields (the atom colours) go on BEFORE the row is
  // selected (and rendered) below, so the first rebuild already paints them.
  // A new structure starts at the default sizes (per-structure, ui/SizePrefs.js),
  // unless its stored record says otherwise.
  if (restoreStoredPrefs) {
    seedContainerSizes(structureContainer);
    restoreStructurePrefs(structureContainer, 'beforeSelect');
  }

  structureShip.container.push(structureContainer);
  selectLastAddedRow();

  // 'afterSelect' fields (focus regions, planes, arrow styles, ...) need the
  // displayed frame and the scene, so they go on once those exist.
  if (restoreStoredPrefs) restoreStructurePrefs(structureContainer, 'afterSelect', fileBrowser.selectedStructure);
  return structureContainer;
}


/** The close() of every file-row dropdown: opening one closes the others
 *  (their buttons stop the click that would otherwise close them). */
const dropdownClosers = [];

/**
 * A dropdown under a file-row button (Download ▾, Open's ▾): the button
 * toggles it; a choice, a click elsewhere, Escape or a resize closes it.
 * ArrowDown on the button opens it at its first entry, and the arrow keys
 * move through the entries.
 * @param {HTMLElement} button
 * @param {HTMLElement} menu
 * @param {{ anchor?: HTMLElement, align?: 'left'|'right' }} [options] the box
 *   the menu hangs under (default the button), and which of its edges the
 *   menu lines up with
 */
function wireDropdownMenu(button, menu, { anchor = button, align = 'right' } = {}) {
  const entries = () => /** @type {HTMLElement[]} */ ([...menu.querySelectorAll('button:not([disabled])')]);
  // Portal the menu to <body> and pin it under the button (position:fixed).
  // Left in the Files dock panel it can't escape that panel's stacking
  // context, so sibling dock panels painted over its lower entries.
  const open = () => {
    for (const closeOther of dropdownClosers) if (closeOther !== close) closeOther();
    if (menu.parentElement !== document.body) document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.position = 'fixed';
    menu.style.top = `${Math.round(r.bottom + 4)}px`;
    menu.style.left = align === 'left' ? `${Math.round(r.left)}px` : 'auto';
    menu.style.right = align === 'left' ? 'auto' : `${Math.round(window.innerWidth - r.right)}px`;
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
  };
  const close = () => {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };
  dropdownClosers.push(close);

  button.addEventListener('click', (e) => {
    e.stopPropagation();
    if (menu.hidden) open(); else close();
  });
  button.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown') return;
    e.preventDefault();
    open();
    entries()[0]?.focus();
  });
  menu.addEventListener('click', close);
  menu.addEventListener('keydown', (e) => {
    const list = entries();
    const i = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      list[(i + step + list.length) % list.length]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      button.focus();
    } else if (e.key === 'Tab') {
      close();
    }
  });
  document.addEventListener('click', (e) => {
    const target = /** @type {Node} */ (e.target);
    if (!menu.hidden && !button.contains(target) && !menu.contains(target)) close();
  });
  // A fixed-position menu can't track the button — close it if the layout moves.
  window.addEventListener('resize', close);
}

export function setupStructureInput({ onLoadStructure, setStatus }) {
  const fileInput = document.getElementById('fileInput');
  const uploadButton = document.getElementById('uploadButton');
  const pasteTextButton = document.getElementById('pasteTextButton');
  const examplesButton = document.getElementById('examplesButton');
  const openMenuButton = document.getElementById('openMenuButton');
  const openMenu = document.getElementById('openMenu');
  const downloadButton = document.getElementById('downloadButton');
  const downloadMenu = document.getElementById('downloadMenu');

  if (typeof onLoadStructure !== 'function') {
    throw new Error('setupStructureInput requires an onLoadStructure callback');
  }
  if (typeof setStatus !== 'function') {
    throw new Error('setupStructureInput requires a setStatus callback');
  }

  // ---- shared file loader (file dialog + drag&drop) ----

  async function loadFiles(files) {
    if (!files || files.length === 0) return;
    setStatus(`Loading ${files.length} structure(s)...`);
    let loadedCount = 0;

    for (const file of files) {
      setStatus(`Loading ${file.name} (${++loadedCount}/${files.length})...`);
      // Hand over a lazy handle rather than the file's contents.
      //
      // This used to be a FileReader that read the whole file up front — as text,
      // or as an ArrayBuffer for the one binary format it knew about (.traj).
      // That forced a decision about how to read the file before anything had
      // decided what the file *was*, and it made a multi-GB WAVECAR impossible
      // to open at all.
      //
      // loadStructure now identifies the format first (io/formats.js) and reads
      // only what that format needs (io/formats.js `materialize`). Text formats
      // still get the entire file as a string, so nothing changes for them.
      await onLoadStructure(FileSource.fromFile(file), file.name);
    }
    setStatus(`${files.length} structure(s) loaded!`);
  }
  openLaunchedFiles = async (files) => {
    try {
      await loadFiles(files);
    } catch (error) {
      reportFileLoadError(error);
    }
  };

  function reportFileLoadError(error) {
    console.error('Error loading structures:', error);
    setStatus('Error loading structures.');
  }

  // ---- Open: the file dialog directly ----

  if (fileInput) {
    fileInput.onchange = async (e) => {
      try {
        await loadFiles(Array.from(e.target.files));
      } catch (error) {
        reportFileLoadError(error);
      }
      fileInput.value = '';
    };
  }

  if (uploadButton && fileInput) {
    uploadButton.addEventListener('click', () => fileInput.click());
  }

  // ---- Open ▾: the other ways in (Paste text…, Examples…) ----

  if (openMenuButton && openMenu) {
    wireDropdownMenu(openMenuButton, openMenu, { anchor: openMenuButton.parentElement ?? openMenuButton, align: 'left' });
  }
  // The examples gallery (ui/ExamplesCatalog.js), fetched on first use: most
  // sessions never open it.
  examplesButton?.addEventListener('click', () => {
    import('./ExamplesCatalog.js')
      .then((m) => m.openExamplesCatalog({ returnFocus: openMenuButton }))
      .catch((error) => console.error('Could not open the examples:', error));
  });

  // ---- Paste text… (in Open ▾): modal dialog with the paste field ----

  const pasteModal = document.createElement('div');
  pasteModal.id = 'pasteTextModal';
  pasteModal.hidden = true;
  pasteModal.innerHTML = `
    <div class="paste-modal" role="dialog" aria-modal="true" aria-label="Paste structure text">
      <textarea id="structureText" placeholder="Paste POSCAR/CIF content, an OPTIMADE structure URL, an Alexandria agm-id, or a CrysViz share link"></textarea>
      <div class="paste-modal-actions">
        <button type="button" id="loadTextButton">Load Structure</button>
        <button type="button" id="cancelTextButton">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(pasteModal);
  const structureText = /** @type {HTMLTextAreaElement} */ (pasteModal.querySelector('#structureText'));
  const loadTextButton = pasteModal.querySelector('#loadTextButton');
  const cancelTextButton = pasteModal.querySelector('#cancelTextButton');

  const optimadeWarningDialog = document.createElement('dialog');
  optimadeWarningDialog.id = 'optimadeWarningDialog';
  optimadeWarningDialog.setAttribute('aria-labelledby', 'optimadeWarningTitle');
  optimadeWarningDialog.innerHTML = `
    <h2 id="optimadeWarningTitle">Structure could not be loaded</h2>
    <p>The provider's CORS policy blocks browser access. Download the structure and use Open instead.</p>
    <button type="button" id="optimadeWarningClose">OK</button>
  `;
  document.body.appendChild(optimadeWarningDialog);
  const optimadeWarningClose = optimadeWarningDialog.querySelector('#optimadeWarningClose');
  let optimadeWarningTimer = null;

  function closeOptimadeWarning() {
    if (optimadeWarningTimer !== null) clearTimeout(optimadeWarningTimer);
    optimadeWarningTimer = null;
    if (optimadeWarningDialog.open) optimadeWarningDialog.close();
  }

  function showOptimadeWarning() {
    closeOptimadeWarning();
    optimadeWarningDialog.showModal();
    optimadeWarningTimer = setTimeout(closeOptimadeWarning, 5000);
  }

  optimadeWarningClose?.addEventListener('click', closeOptimadeWarning);

  function openPasteModal() {
    pasteModal.hidden = false;
    setTimeout(() => structureText.focus({ preventScroll: true }), 0);
  }

  function closePasteModal() {
    pasteModal.hidden = true;
  }

  // A structure fetched from a database remembers where it came from, so a
  // share link can name the entry instead of carrying its coordinates
  // (ui/ShareModule.js; the share codec only does so while the structure is
  // unchanged). The fingerprint is taken from the fetched POSCAR itself, the
  // same way a recipient's browser reads it back. In memory only.
  async function loadWithProvenance(result, source) {
    const before = structureShip.container.length;
    await onLoadStructure(result.content, result.fileName);
    const container = structureShip.container.length > before ? structureShip.container.at(-1) : null;
    if (!container) return;
    try {
      const fetched = readPOSCAR(result.content, result.fileName);
      container.provenance = {
        ...source,
        fingerprint: geometryFingerprint({
          elements: [...fetched.elements],
          lattice: fetched.lattice.map((row) => [...row]),
          positions: fetched.atoms.map((atom) => [...atom.position]),
        }),
      };
    } catch (error) {
      console.warn('Could not fingerprint the fetched structure; share links will embed it.', error);
    }
  }

  async function loadStructureFromText() {
    const raw = structureText.value.trim();
    if (!raw) {
      setStatus('Paste POSCAR, CIF, an OPTIMADE structure URL, an Alexandria agm-id, or a CrysViz share link before loading.');
      structureText.focus({ preventScroll: true });
      return;
    }
    closePasteModal();
    try {
      // A CrysViz share link, whatever domain it names (crysviz.org, a local
      // server, the desktop app): open it here instead of navigating. Imported
      // lazily — ShareModule imports this module.
      if (/^https?:\/\/\S*[#?&](z|q|state|e)=/i.test(raw) && !/\s/.test(raw)) {
        const { openShareLink } = await import('./ShareModule.js');
        setStatus('Opening share link...');
        const opened = await openShareLink(raw);
        setStatus(opened ? 'Loaded shared structure.' : 'Share link not opened.');
        if (opened) structureText.value = '';
        return;
      }
      if (isOptimadeStructureUrl(raw)) {
        setStatus('Fetching structure from OPTIMADE...');
        const result = await fetchOptimadeStructure(raw);
        await loadWithProvenance(result, { kind: 'optimade', url: raw });
      } else if (normalizeAlexandriaId(raw)) {
        setStatus('Fetching structure from Alexandria...');
        const result = await fetchAlexandriaStructure(raw);
        await loadWithProvenance(result, { kind: 'alexandria', id: normalizeAlexandriaId(raw) });
      } else {
        await onLoadStructure(raw, 'pasted');
      }
      structureText.value = '';
    } catch (error) {
      console.warn('Could not load pasted structure:', error);
      if (error?.code === 'OPTIMADE_CORS_OR_NETWORK') {
        showOptimadeWarning();
      } else {
        setStatus(`Error: ${error.message}`);
      }
    }
  }

  if (pasteTextButton) pasteTextButton.addEventListener('click', openPasteModal);
  if (cancelTextButton) cancelTextButton.addEventListener('click', closePasteModal);
  pasteModal.addEventListener('click', (e) => {
    if (e.target === pasteModal) closePasteModal(); // backdrop click
  });
  pasteModal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePasteModal();
  });

  if (loadTextButton) {
    loadTextButton.addEventListener('click', (event) => {
      event.preventDefault();
      loadStructureFromText();
    });
  }

  structureText.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      loadStructureFromText();
    }
  });

  // ---- Download: dropdown of export formats (#saveButton = POSCAR, wired
  //      by ui/SavePanel.js) ----

  if (downloadButton && downloadMenu) wireDropdownMenu(downloadButton, downloadMenu);

  // ---- Drag & drop: the Files window and the 3D view are drop targets ----

  function preventDefaults(e) {
    e.preventDefault();
    e.stopPropagation();
  }

  /** The drop target under the pointer: the Files panel window or #view. */
  function dropTargetFor(eventTarget) {
    if (!(eventTarget instanceof Element)) return null;
    return eventTarget.closest('.cv-panel[data-panel-id="files"]')
      || eventTarget.closest('#view');
  }

  let dropHoverEl = null;
  function setDropHover(el) {
    if (dropHoverEl === el) return;
    if (dropHoverEl) dropHoverEl.classList.remove('cv-drop-hover');
    dropHoverEl = el;
    if (dropHoverEl) dropHoverEl.classList.add('cv-drop-hover');
  }

  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    document.body.addEventListener(eventName, preventDefaults, false);
  });

  document.body.addEventListener('dragover', (e) => {
    setDropHover(dropTargetFor(e.target));
  });

  document.body.addEventListener('dragleave', (e) => {
    // Pointer left the window (or moved to browser chrome).
    if (!e.relatedTarget) setDropHover(null);
  });

  document.body.addEventListener('drop', async (e) => {
    const target = dropTargetFor(e.target);
    setDropHover(null);
    if (!target) return;
    try {
      await loadFiles(Array.from(e.dataTransfer.files));
    } catch (error) {
      reportFileLoadError(error);
    }
  });
}

// The shared file loader, once setupStructureInput has built it.
let openLaunchedFiles = null;

/**
 * Opened from the OS: manifest.webmanifest file_handlers make the installed
 * CrysViz an "Open with" choice (or the default app) for its formats, and the
 * browser hands the files over through window.launchQueue. Called by
 * host/early.js once start-up is over: the browser holds the files until a
 * consumer is set, and delivers them at once when it is — set during start-up
 * (it used to be), the file loaded first and the default structure loaded
 * after it took the view. With launch_handler focus-existing, files opened
 * later arrive here in the window that is already open. Chromium only;
 * elsewhere launchQueue does not exist and this does nothing.
 */
export function acceptLaunchedFiles() {
  window.launchQueue?.setConsumer(async ({ files }) => {
    if (!files?.length || !openLaunchedFiles) return;
    await openLaunchedFiles(await Promise.all(files.map((handle) => handle.getFile())));
  });
}
