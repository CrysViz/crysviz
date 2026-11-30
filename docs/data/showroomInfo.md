# Showroom

Videos of the structure for talks and slides. Open it from **Files ▸ Download ▸ Video…** (or search for *video*). Two modes share the frame rate, size and area settings.

## Showroom 360°

The structure turns once, all the way round, and the video loops seamlessly: set PowerPoint's or Keynote's **Loop until stopped** and it spins without a jump.

- **Axis**: **Screen vertical** is a classic turntable; **Screen horizontal** tumbles it over the top; **World x / y / z** and **Lattice a / b / c** turn it about that direction (an axis pointing out of the screen spins the picture in place, a tilted one precesses).
- **Direction**: as seen looking down the axis from its tip — for the screen vertical axis, from above (counter-clockwise swings the front to the right).
- **Speed**: seconds per full turn (2–60 s), with the angular speed in °/s. The clip is exactly one turn long.
- **▶ Preview** plays the turn in the view at the chosen speed until **■ Stop preview**, which puts the view back where it was. Grabbing the view (drag, wheel) or loading a structure ends the preview where it is.
- **● Record** renders every frame offline at the chosen size — independent of the screen and of how fast the computer is — then downloads `<structure>_showroom.mp4`. The view is put back exactly afterwards. **Cancel** stops it.

With ray or path tracing on, every frame is traced to full quality, which can take a long time; switch to a raster style in **Visual ▸ Rendering** for a quick video.

## Free recording

Like a screen recording of the 3D view: **● Start recording**, then work as usual — rotate, zoom, play a trajectory, switch settings. A small **REC** pill shows the time; **■ Stop** (or **Esc**) ends the recording and downloads `<structure>_recording.mp4`. Closing this window or loading a new structure also stops it and saves what was recorded.

The video shows the view as drawn on screen. **As on screen** records it pixel for pixel; larger sizes are upscaled (the window says so).

- The video is kept in memory until it is saved, so a recording stops by itself at 500 MB of video (the window shows roughly how many minutes that is at the chosen size; a mostly still view lasts much longer) or after 30 minutes, and saves.
- Resizing the view (the browser window, the side panel) also stops and saves the recording: the area would no longer show the same part of the scene.
- If the computer cannot encode as fast as it draws, frames are dropped (the previous frame stays on screen a little longer); the status line says how many. A smaller size or frame rate helps.

## Shared settings

- **Frame rate**: 24, 30 or 60 fps.
- **Size**: **720p**, **1080p** and **4K** set the short side (1920×1080 for a 16:9 area, 1080×1080 for a square one); **As on screen** uses the area's own pixels. Very large sizes are limited to what the graphics card and the video encoder accept.
- **Area**: the **Whole view**, or a **Region** framed with the same crop tool as the image export, which opens when you press Record or Start. Its shape starts at 16:9, 4:3 or 1:1 (**Lock aspect** keeps it) or free; the last region is remembered until the tab is closed.
- **Structure only** leaves out the axes gizmo, colour bars and composition legend, which are otherwise in the video where they sit on screen.
- What is drawn in the 3D scene is in the video, atom labels, charges and measurements included. Labels that are page elements laid over the view — the Bond Length histogram's **Show distances** labels — are not, as in image exports; nor are windows, menus or the recording pill.

The line under the settings tells the format: **MP4 (H.264)** where the browser can encode it (plays in PowerPoint, Keynote, QuickTime and browsers), else **WebM** (VP9 or VP8). The video stays on your computer: nothing is uploaded.
