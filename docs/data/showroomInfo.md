# Showroom

Videos of the structure for talks and slides. Open it from **Files ▸ Download ▸ Video…** (or search for *video*). Two modes share the frame rate and area settings; each keeps its own size and quality, and **Detail** is for Showroom 360° only.

## Showroom 360°

The structure turns once, all the way round, and the video loops seamlessly: set PowerPoint's or Keynote's **Loop until stopped** and it spins without a jump.

- **Axis**: **Screen vertical** is a classic turntable; **Screen horizontal** tumbles it over the top; **World x / y / z** and **Lattice a / b / c** turn it about that direction (an axis pointing out of the screen spins the picture in place, a tilted one precesses).
- **Direction**: as seen looking down the axis from its tip — for the screen vertical axis, from above (counter-clockwise swings the front to the right).
- **Speed**: seconds per full turn (2–60 s), with the angular speed in °/s. The clip is exactly one turn long.
- **▶ Preview** plays the turn in the view at the chosen speed until **■ Stop preview**, which puts the view back where it was. Grabbing the view (drag, wheel) or loading a structure ends the preview where it is.
- **● Record** renders every frame offline at the chosen size — independent of the screen and of how fast the computer is — then downloads `<structure>_showroom.mp4`. The view is put back exactly afterwards. **Cancel** stops it.
- **Detail**: **Normal** renders each frame at the video's size. **Fine (2×)** renders it at twice the width and height — the structure, the axes gizmo, colour bars and legends alike, so everything keeps its size in the picture — and scales it down to the video's size (each video pixel the average of four), as an image export at twice the size looks on screen: thin bonds and cell edges come out smooth, and ray-tracing grain averages out. It takes about 4× as long to render; the video's size, bitrate and file size stay those of **Size** and **Quality**. Where twice the size is too large — more than the graphics card renders in one pass (the limit grows with **Allocated GPU memory** in **Settings ▸ Graphics**), or more than 4096×4096 pixels, which some browsers cannot draw (twice 4K is) — Fine renders at the largest scale that fits, which the window shows, or not at all below 1.25× (Record then uses Normal, and the window says so). The line under the settings shows the size frames are rendered at.

With ray or path tracing on, a warning in this window says so: every frame is traced to full quality, which can take a long time (especially without a dedicated graphics card). A video at Normal detail is less sharp than an image export, which is usually made at a larger size: for the same sharpness choose **Detail: Fine** (about 4× the time) and **Quality: High**, which keeps the fine grain from costing sharpness in the video. Switch to a raster style in **Visual ▸ Rendering** for a quick video. Free recording is off while ray or path tracing is on, because the view is grainy whenever it moves; switching to a tracer during a free recording stops it and saves what was recorded.

## Free recording

Like a screen recording of the 3D view: **● Start recording**, then work as usual — rotate, zoom, play a trajectory, switch settings. This window folds up to its title bar so it does not cover the view, and a small **REC** pill shows the time; drag the pill elsewhere if it is in the way. **■ Stop** (or **Esc**, when no dialog, menu or search is open and you are not typing in a field) ends the recording and downloads `<structure>_recording.mp4`. Closing this window or loading a new structure also stops it and saves what was recorded.

The video shows the view as drawn on screen, so the size starts at **As on screen**, which records it pixel for pixel; **½ of screen** records it at half the width and height (a quarter of the pixels, a much smaller file); larger sizes are upscaled (the window says so). Each mode remembers its own size and quality.

The axes gizmo, colour bars and composition legend are drawn onto every frame the way **Download ▸ Image…** draws them: the same Min/Max and ticks on the colour bars, the gizmo rendered sharp at the video's size, everything where it sits on screen.

- The video is kept in memory until it is saved, so a recording stops by itself at 250 MB of video (the window shows roughly how many minutes that is at the chosen size; a mostly still view lasts much longer) or after 30 minutes, and saves.
- Resizing the view (the browser window, the side panel) also stops and saves the recording: the area would no longer show the same part of the scene.
- If the computer cannot encode as fast as it draws, frames are dropped (the previous frame stays on screen a little longer); the status line says how many. A smaller size or frame rate helps.
- If the video encoder fails, the recording stops at once and saves what was recorded until then; the window says what went wrong (or that nothing could be saved).

While a video is being recorded, **Download ▸ Image…** is unavailable: an image export would resize or take over the view being recorded.

## Shared settings

- **Frame rate**: 24, 30 or 60 fps.
- **Size**: **480p**, **720p**, **1080p** and **4K** set the short side (1920×1080 for a 16:9 area, 1080×1080 for a square one); **As on screen** uses the area's own pixels and **½ of screen** half as many in each direction. Very large sizes are limited to what the graphics card and the video encoder accept. Showroom 360° starts at 1080p, the free recording at As on screen.
- **Quality**: how many bits per second the video may use. **Balanced** keeps thin bonds and cell edges sharp while everything moves; **Small file** uses 40 % of that — lines soften a little in motion, fine for slides and e-mail; **High** doubles it, for footage you want to edit further. The line under the settings shows the rate and the estimated file size (for a free recording, per minute of motion: a mostly still view takes far less). Together with a smaller size this is what makes a video light: at 30 fps a 10-second turn is about 15 MB at 1080p Balanced, 6 MB at 1080p Small file and under 2 MB at 480p Small file.
- **Area**: the **Whole view**, or a **Region** framed with the same crop tool as the image export, which opens when you press Record or Start. Its shape starts at 16:9, 4:3 or 1:1 (**Lock aspect** keeps it) or free; the last region is remembered until the tab is closed.
- **Structure only** leaves out the axes gizmo, colour bars and composition legend, which are otherwise in the video where they sit on screen, drawn as in an image export of the same area.
- What is drawn in the 3D scene is in the video, atom labels, charges and measurements included. Labels that are page elements laid over the view — the Bond Length histogram's **Show distances** labels — are not, as in image exports; nor are windows, menus or the recording pill.

The line under the settings tells the format: **MP4 (H.264)** where the browser can encode it (plays in PowerPoint, Keynote, QuickTime and browsers), else **WebM** (VP9 or VP8). The video stays on your computer: nothing is uploaded.
