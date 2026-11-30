# mp4-muxer (vendored)

CrysViz vendors the ESM build of mp4-muxer 5.2.2 for the Showroom window's
video export (render/VideoEncoderModule.js): WebCodecs H.264 chunks are packed
into an MP4 file in the browser. Normal viewer startup never loads it; it is
imported only when a video is recorded.

Files, unmodified apart from the name:

- `mp4-muxer.js`   = `build/mp4-muxer.mjs` from the npm package `mp4-muxer@5.2.2`
- `mp4-muxer.d.ts` = `build/mp4-muxer.d.ts` (type declarations, for tsc)

Source: https://github.com/Vanilagy/mp4-muxer (npm: `npm pack mp4-muxer@5.2.2`).
sha256 of `mp4-muxer.js`: d2c4c782f180c86ed30b1f5d9487a34a0d370bf9b4535285734ea187d38f9bb5

mp4-muxer is released under the MIT license; see [LICENSE](./LICENSE).
