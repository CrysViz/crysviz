# Storage Information

CrysViz runs in your browser. Everything it keeps stays on **YOUR device**, in this browser.

**Settings for each structure** (always on): for each structure you work with, CrysViz remembers the
settings below in this browser. They come back when you load the same file again, also after closing the
browser. The structures themselves are not stored by this.
  - atom colours
  - atom and bond sizes
  - bond lengths you changed
  - focus regions
  - the isosurface value, colour and opacity of a volumetric field
  - crystal planes, including the field and colour map shown on them
  - spin and force arrow settings (length, size, colours and colour map)
  - the supercell
  - the cell boundary

**Keep structures after reload** (Storage; experimental for now: the switch is there only with `?experimental` on the address, and without it nothing is kept or restored; off until you turn it on; the choice is remembered): CrysViz
stores the loaded structures in the browser's private file storage on this device and loads them back
when it starts again, also after closing the browser:
  - every structure in the Files list, in its order, as a `.crysviz` session (what Files ▸ Download ▸
    CrysViz saves): all frames with their energies, forces, stress and spins, colours and styles,
    volumetric fields, crystal planes, the settings of MD runs and relaxations, the MD plot, and the
    velocities of a trajectory's last frame (so Continue MD can go on from it)
  - which structure and frame was shown, the display settings, the camera and the measurements
  - not the start-up example while it is untouched

**Several tabs:** every CrysViz tab keeps its own structures, and a reload brings back that tab's. When a
tab is closed, its structures stay kept: the next new CrysViz tab (after closing the browser too) asks whether
to open them — **Open them**, **Not now** (they stay kept, and the next new tab asks again), or **Stop keeping
structures** (deletes every kept structure and turns keeping off). **Open them here** in the Storage section
loads them into an open tab, below its own. The Storage section says what this tab, the other open tabs and
closed tabs keep. Switching it on or off applies to every tab; off stays off until you turn it on again.

An MD trajectory whose frames are kept on disk (Atomistic ▸ MD, when a run would pass the memory limit) is kept by naming its frames file, not copied. A structure is stored about two seconds after it changes, and the trajectory of an MD run or
relaxation when the run ends (a reload while it runs loses the run). A keyboard reload (Ctrl/⌘+R, F5)
stores what is waiting first. All kept structures together, of all tabs, may take **5 GB**, and the browser may set a
lower limit for the site; a structure that does not fit, or is too large to write as one session (about
0.5–1 GB), is not kept, and the Storage section says which. A share link or a file you open at the start loads
first and stays the one shown, with its own view; the kept structures then come back below it. The line under the switch says what is kept and how much. If it says the
browser may clear them when the disk runs low, the browser did not promise to keep the storage: download
what you cannot lose. Private windows often do not allow it at all.

Turning the switch off deletes everything it stored, also for the other tabs. Frames files of MD runs kept on disk without this switch are removed when their row is deleted or at the next start. **Clear local data** (Settings) removes all of it too,
together with the settings for each structure, your window layout, theme and custom settings. Clearing the
site's data in the browser removes it as well.

**Desktop app:** `crysviz` opens on the same local address each time (`http://127.0.0.1:29317`), so its
settings and kept structures are there at the next start. If another program uses that port, it takes
another one for that start, which does not see them.

**Important:** No data is leaving your device unless you connnect to the backend server hosted by the Theoretical Physics Division at Linköping University. If you do so we can at this point not guarantee that filenames or information about your structure are not saved on our server in log files. However, these log files are only used for performance analysis and error tracking, and will be periodically deleted. 


**Trajectory memory** (Memory): how much memory a loaded trajectory's frames may take. A larger
trajectory asks what to load: every n-th frame, the first frames that fit, or everything (this once,
or raising this limit to fit). **Allocated GPU memory** (Graphics) applies to the PNG export only, and to Showroom 360° videos, which render each frame the same way.

Contact *Florian Trybel (florian.trybel@liu.se)* if you need any more information. 
