# View

Camera and view-direction controls for the 3D scene.

- **x / y / z / a / b / c** buttons snap the camera to look down that Cartesian axis or lattice vector.
- Long-pressing an axis button reveals **▲/▼** step-rotate arrows that turn the view in small steps around that axis. The View window's ≡ menu **Stepwise buttons** section can keep them always visible (**On**), disable them (**Off**), or reveal them on long press (**Long press**, the default).
- **Step** sets how far one arrow click turns, the same for all six axes: 5° by default, anything from 0.1° to 180° (decimals such as 2.5 work). Edit it in the **step** field shown with the arrows, under Reset and the lock, or in the ≡ menu's **Step** row; the two always agree and the value is remembered. ↑/↓ in the field step it by whole degrees (Shift: by 10°), Escape undoes the edit, and an entry that is not a valid angle goes back to the last valid step.
- **Reset** restores the default framing, centered on the current structure.
- Long-pressing **Reset** opens **Recenter** (the structure back in the middle, rotation and zoom kept: after panning away or editing) and **Recenter and fit** (rotation kept, zoom fitted to the structure). Ctrl+F (⌘F) *recenter* finds them too.
- Perspective/Parallel, Damping and Auto-rotation are configured in the **Visual** window's Camera section.
