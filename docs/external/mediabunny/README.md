# Mediabunny (vendored subset)

CrysViz vendors a bundle of the parts of Mediabunny 1.66.0 that the Showroom
window's video export (render/VideoEncoderModule.js) uses: WebCodecs video
chunks (H.264, or VP9/VP8) are written into an MP4 or WebM file in memory.
Normal viewer startup never loads it; it is imported only when a video is
recorded.

The bundle holds `Output`, `Mp4OutputFormat`, `WebMOutputFormat`,
`BufferTarget`, `EncodedVideoPacketSource` and `EncodedPacket`, and the code
they need (the ISOBMFF and Matroska writers, codec-data helpers). Mediabunny's
input side (file, URL and stream readers, demuxers, decoders, conversion) is
not in it: the file makes no network requests (no `fetch`, `XMLHttpRequest`,
`WebSocket`, `sendBeacon`) and has no `eval` or `new Function`.

Files:

- `mediabunny.js`: the esbuild bundle below, unminified, Mediabunny's code
  unmodified; its MPL-2.0 copyright notice is kept at the end of the file.
- `mediabunny.d.ts`: type declarations of the same six exports (for tsc),
  rolled up by API Extractor from the package's own declarations.
- `LICENSE`: the Mozilla Public License 2.0, from the package.

Source: https://github.com/Vanilagy/mediabunny (npm: `mediabunny@1.66.0`,
integrity `sha512-0Zff/qLkY1ZRyjBEt2vQjLeMigmU/dFKwJLpiPyCiskIel2f2R2kqMxaLYbeHN+rmyz4PVwwLSnU9anjUHHeJQ==`).

sha256 of `mediabunny.js`: d5fa53e9d1ec59ec13a49ad783606065c568c38fe7d84c905a8dd2a242a39636
sha256 of `mediabunny.d.ts`: d1092f73274d99ba0cbc3da23d203ed604446ffc16355635f3fc120bbbb605fc

## Rebuilding

In an empty directory (Node 22, npm 10):

```sh
npm install --save-exact mediabunny@1.66.0 esbuild@0.28.2
cat > mediabunny-entry.js <<'EOF'
// The parts of Mediabunny that CrysViz's Showroom video export uses: muxing
// already-encoded video into an MP4 or WebM file in memory.
export {
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  BufferTarget,
  EncodedVideoPacketSource,
  EncodedPacket,
} from 'mediabunny';
EOF
npx esbuild mediabunny-entry.js --bundle --format=esm --platform=browser --target=es2022 --legal-comments=eof \
  '--banner:js=// Mediabunny 1.66.0 (MPL-2.0, https://github.com/Vanilagy/mediabunny): the subset CrysViz uses, bundled with esbuild 0.28.2; see README.md.' \
  --outfile=mediabunny.js
```

The type declarations, in a second empty directory (API Extractor analyses
with the TypeScript it bundles, 6.0.3):

```sh
echo '{ "name": "mediabunny-dts", "private": true }' > package.json
npm install --save-exact mediabunny@1.66.0 @microsoft/api-extractor@7.60.1
cat > entry.d.ts <<'EOF'
export {
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  BufferTarget,
  EncodedVideoPacketSource,
  EncodedPacket,
} from 'mediabunny';
EOF
cat > tsconfig.json <<'EOF'
{ "compilerOptions": { "module": "ESNext", "moduleResolution": "Bundler", "target": "ES2022", "lib": ["ES2022", "DOM"], "strict": true, "skipLibCheck": true, "types": [] }, "files": ["entry.d.ts"] }
EOF
cat > api-extractor.json <<'EOF'
{
  "$schema": "https://developer.microsoft.com/json-schemas/api-extractor/v7/api-extractor.schema.json",
  "mainEntryPointFilePath": "<projectFolder>/entry.d.ts",
  "bundledPackages": ["mediabunny"],
  "compiler": { "tsconfigFilePath": "<projectFolder>/tsconfig.json" },
  "apiReport": { "enabled": false },
  "docModel": { "enabled": false },
  "tsdocMetadata": { "enabled": false },
  "dtsRollup": { "enabled": true, "untrimmedFilePath": "<projectFolder>/out/mediabunny.d.ts" },
  "messages": {
    "extractorMessageReporting": { "default": { "logLevel": "none" } },
    "tsdocMessageReporting": { "default": { "logLevel": "none" } },
    "compilerMessageReporting": { "default": { "logLevel": "warning" } }
  }
}
EOF
npx api-extractor run --local   # writes out/mediabunny.d.ts (warnings about unexported types are expected)
```

Both are build tools only; neither ships. `npm audit` on the first directory
reports no vulnerabilities.

Mediabunny is released under the Mozilla Public License 2.0; see
[LICENSE](./LICENSE). Its files carry no "Incompatible With Secondary
Licenses" notice, so they may be distributed with CrysViz under the AGPL-3.0
(MPL-2.0 section 3.3), while they themselves stay under the MPL-2.0.
