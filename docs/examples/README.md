# Examples catalogue

The gallery behind **Files ▸ Open ▾ ▸ Examples…** (and the `#example=<id>` link). Each
example is a `.crysviz` session — what **Files ▸ Download ▸ CrysViz** saves: the structure or
trajectory, colours and styles, camera, fields, planes, measurements — plus a thumbnail and an
entry in `catalog.json`. Opening one is the same as opening that file with **Open**: a new
row in the Files list, selected, with the session's view.

Code: `docs/io/ExampleCatalog.js` (manifest, loading, the `#example=` link),
`docs/ui/ExamplesCatalog.js` (the gallery). This folder ships with the web app and the Python
package as it is; nothing else needs registering.

The three examples here now are placeholders made from structures already in the repository
(the built-in YBCO, the SrB₃C₃ clathrate, a synthetic Si trajectory). Replace them freely.

## Adding an example

1. **Make the session.** Open the structure in CrysViz, set it up as it should be shown
   (colours, polyhedra, supercell, camera, the trajectory frame…), then
   **Files ▸ Download ▸ CrysViz**. Keep the file small — it is downloaded when its card is
   clicked: well under 300 kB is good, 512 kB is the hard limit the unit test enforces.
   For a long trajectory, copy a stretch of its frames into a new row (the row's ⧉) and save
   that.
2. **Drop it here**, under a plain name: letters, digits, `-`, `_`, `.`
   (e.g. `docs/examples/perovskite-tilts.crysviz`). The file name becomes the row's name in
   the Files list.
3. **Add an entry** to `catalog.json`, in the order the cards should appear:

   ```json
   {
     "id": "perovskite-tilts",
     "title": "Octahedral tilts in CaTiO₃",
     "description": "One line on what to look at.",
     "file": "perovskite-tilts.crysviz",
     "thumbnail": "thumbnails/perovskite-tilts.webp",
     "tags": ["oxide", "polyhedra"],
     "credit": "Structure: where it comes from"
   }
   ```

   - `id`: lower-case letters, digits and `-`, unique. It is the link:
     `https://crysviz.org/#example=perovskite-tilts`. Keep it once published.
   - `title`, `description` (one line), `file`, `thumbnail`: required. `file` and
     `thumbnail` are paths relative to this folder (no `..`, no `http…`).
   - `tags`, `credit`: optional, shown on the card.
4. **Make the thumbnail** (16:10; PNG, JPEG or WebP, under 150 kB). Either let the app
   render it from the session:

   ```bash
   CRYSVIZ_BROWSER=chromium tools/browsertest/run.sh gen_example_thumbnails.js
   ```

   (one-time setup: `make browsertest-setup`). It makes every thumbnail that is missing, by
   opening `#example=<id>` and rendering the view with the app's own image export at
   480×300, cropped to the structure. `EXAMPLES=perovskite-tilts` remakes just that one,
   `FORCE=1` remakes all. Or save any 16:10 picture under the `thumbnail` path yourself
   (e.g. **Download ▸ Image…** with a 16:10 region, then convert).
5. **Check**: `node --test tools/unittest/examplescatalog.test.mjs` — valid JSON, required
   fields, unique ids, every file present, every session one CrysViz opens, sizes within
   limits. Then open the gallery (`make serve`) and click the new card.

To remove an example, delete its entry and its two files. To change one, overwrite its
`.crysviz` and remake its thumbnail (`EXAMPLES=<id>`).
