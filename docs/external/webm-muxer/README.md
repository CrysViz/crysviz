# webm-muxer (vendored)

CrysViz vendors the ESM build of webm-muxer 5.1.4 for the Showroom window's
video export (render/VideoEncoderModule.js): the fallback when the browser
cannot encode H.264 — WebCodecs VP9/VP8 chunks are packed into a WebM file in
the browser. Normal viewer startup never loads it; it is imported only when a
WebM video is recorded.

Files, unmodified apart from the name:

- `webm-muxer.js`   = `build/webm-muxer.mjs` from the npm package `webm-muxer@5.1.4`
- `webm-muxer.d.ts` = `build/webm-muxer.d.ts` (type declarations, for tsc)

Source: https://github.com/Vanilagy/webm-muxer (npm: `npm pack webm-muxer@5.1.4`).
sha256 of `webm-muxer.js`: 53710543cecc4db7b6cd23fb0d9b308aa3374697f43a6149a8497f0a8547f0cb

webm-muxer is released under the MIT license; see [LICENSE](./LICENSE).
