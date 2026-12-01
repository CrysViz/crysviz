# CrysViz Addons

An **addon** is a self-contained tool in its own window. It can read the
structure shown in the main viewer and move its atoms live.

There is no separate addon framework: an addon is an ordinary window,
registered like the built-in Energy Landscape and EOS tools, plus the small
`AddonAPI` (`docs/ui/AddonAPI.js`) for talking to the viewer.

---

## Step 1 — write the window body

Create `docs/ui/<Name>Panel.js` with a function that fills the window body and
one that cleans up. Start from `docs/ui/DummySplitPanel.js` (the minimal
example) or `docs/ui/LandscapePanel.js` (a real addon).

```js
import { createAddonAPI } from './AddonAPI.js';

let api = null;

export function addMyAddonPanel(targetId) {
  const body = document.getElementById(targetId);
  if (!body) return;
  body.innerHTML = `<div class="control-group">…your UI…</div>`;
  api = createAddonAPI();
  api.onStructureChange((structure) => { /* refresh */ });
}

export function removeMyAddonPanel() {
  api?.dispose();
  api = null;
}
```

Styles go in a CSS file under `docs/styles/` (no inline styles in JS; see
`agent_guides/STYLE.md`).

## Step 2 — register the window

Add a `registerPanel` call in `docs/ui/panels/defaultPanels.js`:

```js
registerPanel({
  id: 'myAddon',
  title: 'My Addon',
  lifecycle: 'persistent',
  infoMd: './data/myAddonInfo.md',          // the window's ⓘ help text
  available() { return true; },
  buildContent(body) { addMyAddonPanel(body.id); },
  onDestroyContent() { removeMyAddonPanel(); },
  defaults: { dock: 'right', closed: true }, // 'right' = the wide side dock
});
```

`dock: 'left'` puts it in the main dock instead; users can drag any window to
either dock or let it float. A tool with controls and a large plot can use two
windows, as Energy Landscape does (`landscape` in the main dock, `landscapePlots`
in the side dock, opened with `openPanel('landscapePlots')` when there is data).

---

## Step 3 — read and drive the structure & atoms

Get the API with `createAddonAPI()` when your window body is built (Step 1). Everything below is a method on that object
(`docs/ui/AddonAPI.js` is the source of truth).

### Reading the structure

```js
const structure = api.getStructure();  // the active (primary) structure, or null
```

A structure exposes:

- `structure.atoms` — array of atoms; **positions are fractional**:
  `structure.atoms[i].position === [x, y, z]` in lattice coordinates.
- `structure.elements` — a **parallel** array of element symbols.
  ⚠️ An `Atom` has **no `.element` property** — read the symbol as
  `structure.elements[i]`, index-matched to `structure.atoms[i]`.
- `structure.lattice` — the 3×3 cell; `structure.periodic` — periodicity flags.

### Moving atoms live (the fast path)

Two calls, mirroring how the MD stream and the relaxer update the viewer:

```js
// On every interaction tick (drag, slider input) — cheap in-place update of
// atoms + bonds, no topology rebuild. `frac` is one [x,y,z] triple per atom,
// in structure.atoms order. Returns false if it had to bail (topology changed).
api.setFracPositions(frac);

// Once, when the interaction ENDS (pointer up / slider release) — re-wraps
// periodic images and does a full rebuild so bond topology (and polyhedra)
// match the final positions.
api.commitPositions();
```

Pattern: call `setFracPositions` continuously while the user is dragging, then
`commitPositions` once on release. Do **not** call `commitPositions` on every
tick — it's the expensive full rebuild.

### Loading a whole structure

```js
// Parse text (POSCAR / CIF / XYZ / …) and add it to the file browser, selected.
// `format` helps the sniffer pick a parser via the filename. Async.
const container = await api.loadStructure(text, 'poscar', 'my_structure');
```

Use this when your addon carries its own reference structure (the
energy-landscape addon builds a POSCAR from its JSON and loads it when the
active structure doesn't match).

### Interacting with the file browser

Beyond loading, an addon can list what's already loaded and select an existing
structure/frame — the same as the user clicking a row:

```js
// Every loaded row: { index, name, frames }. `frames` > 1 means a trajectory.
const rows = api.getStructures();

// Select a loaded structure by row index + 0-based frame. Drives the browser
// highlight and the 3D view, and fires onStructureChange. Returns false if out
// of range.
api.selectStructure(rowIndex, frame);
```

This is the primitive for **"click something in my addon → show that
structure"**. For example, an EOS E–V plot whose points came from a loaded
trajectory (one row, one frame per volume) can, on point click, do:

```js
// pointIndex is the E–V point the user clicked; eosRow is the file-browser row
// the EOS data was read from.
api.selectStructure(eosRow, pointIndex);
```

and the main viewer jumps to that volume's structure.

### Reacting to changes

```js
// Fires whenever the active structure changes — user row click, step change,
// your own selectStructure(), or a load. Returns an unsubscribe fn; api.dispose()
// also drops it. (Wire it once when the window body is built.)
api.onStructureChange((structure) => { /* re-highlight the matching point, etc. */ });

// Theme switched (light/dark). Returns an unsubscribe fn. Use getTheme() for
// the current { name, isDark, token('--some-css-var') } to restyle canvases.
const stop = api.onThemeChange((theme) => { /* recolor */ });
```

**Clean up:** call `api.dispose()` from your window's `onDestroyContent` (Step 2)
to drop all subscriptions this API handed out — otherwise a structure/theme
change would fire into your torn-down addon.

Full API surface: `getStructure`, `getStructures`, `selectStructure`,
`setFracPositions`, `commitPositions`, `loadStructure`, `onStructureChange`,
`getTheme`, `onThemeChange`, `dispose`.

---

## Reference examples

| Addon | Files | Shows |
|-------|-------|-------|
| **Side Dock Demo** | `docs/ui/DummySplitPanel.js` | The minimal window wiring. |
| **Energy Landscape** | `docs/ui/LandscapePanel.js`, `docs/addons/landscape/{landscape,heatmap}.js` | Controls and plots windows, file loading, live atom driving through the API. |
| **EOS Fitting** | `docs/ui/EOSPanel.js`, `docs/ui/EOSPlotsPanel.js`, `docs/eos/eosPlots.js` | Controls and plots windows with Plotly charts. |
