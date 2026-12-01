// Region image export (render/ImageExportModule.js planSourceRender): a crop
// chosen with ui/CropOverlay.js ("Choose region", the Showroom's Area: region)
// must be rendered with at least as many source pixels as the output has —
// output ÷ crop fraction for the whole source, × the 1.25 raster supersample —
// not capped at the output's own long edge and then upscaled (a 640×360 PNG
// of a region 32 % of the view wide used to get 256 source pixels across:
// 2.5× upscaled, visibly soft). Checks:
//   1. the source render of a region export covers the region at >= 1.25:1,
//      and its picture is as sharp as the same part of a full-view export at
//      the equivalent scale;
//   2. a full-view export renders the same source size as always;
//   3. a region whose source exceeds the one-pass GPU budget renders tiled —
//      only the tiles covering the crop — and matches the one-pass render;
//   4. exportOnePassScale (the Showroom's Fine detail) accounts for the crop.
'use strict';
const H = require('../harness');

(async () => {
  const { browser, page, errors } = await H.launchApp();
  H.check('webgl available', await H.webglAvailable(page));
  await H.loadDefaultStructure(page); // YBCO

  // Shared in-page helpers: decode a PNG, record the renderer sizes an export
  // asks for (the last one is the live view's restore), a sharpness measure.
  await page.evaluate(() => {
    window.__rx = {
      async decode(blob) {
        const bmp = await createImageBitmap(blob);
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        return { width: bmp.width, height: bmp.height, ctx };
      },
      async sizesDuring(fn) {
        const { app } = await import('./state/store.js');
        const sizes = [];
        const orig = app.renderer.setSize;
        app.renderer.setSize = function (w, h, s) { sizes.push([w, h]); return orig.call(this, w, h, s); };
        try {
          const result = await fn();
          return { result, sizes: sizes.slice(0, -1) };
        } finally {
          app.renderer.setSize = orig;
        }
      },
      // Mean absolute luminance step between horizontal and vertical
      // neighbours over an x,y,w,h box: blur lowers it.
      sharpness(ctx, x, y, w, h) {
        const d = ctx.getImageData(x, y, w, h).data;
        const lum = (i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        let sum = 0;
        let n = 0;
        for (let j = 0; j < h - 1; j++) {
          for (let i = 0; i < w - 1; i++) {
            const k = (j * w + i) * 4;
            sum += Math.abs(lum(k) - lum(k + 4)) + Math.abs(lum(k) - lum(k + w * 4));
            n += 2;
          }
        }
        return sum / n;
      },
      // A crop of the view `fw` wide, 16:9 on screen, centred.
      region(fw) {
        const view = document.getElementById('view');
        const fh = (fw * view.clientWidth * 9 / 16) / view.clientHeight;
        return { x0: 0.5 - fw / 2, y0: 0.5 - fh / 2, x1: 0.5 + fw / 2, y1: 0.5 + fh / 2 };
      },
    };
  });

  // --- 1. source density and sharpness of a region export ---
  const dense = await page.evaluate(async () => {
    const { captureSceneToPng } = await import('./render/index.js');
    const rx = window.__rx;
    const view = document.getElementById('view');
    const crop = rx.region(0.32);
    const { result: blob, sizes } = await rx.sizesDuring(() => captureSceneToPng({ width: 640, height: 360, crop }));
    const [srcW, srcH] = sizes[sizes.length - 1];
    const region = await rx.decode(blob);
    // The full view at the scale the region is shown at (640 / 0.32 wide):
    // the same part of it, cut out at the region's own pixel box.
    const fullW = 2000;
    const fullH = Math.round(fullW * view.clientHeight / view.clientWidth);
    const full = await rx.decode(await captureSceneToPng({ width: fullW, height: fullH }));
    const fx = Math.round(crop.x0 * fullW);
    const fy = Math.round(crop.y0 * fullH);
    return {
      srcW, srcH,
      regionSrcW: srcW * (crop.x1 - crop.x0),
      regionSrcH: srcH * (crop.y1 - crop.y0),
      dims: [region.width, region.height],
      sharpRegion: rx.sharpness(region.ctx, 0, 0, 640, 360),
      sharpFull: rx.sharpness(full.ctx, fx, fy, 640, 360),
    };
  });
  H.check('region export has the requested size', dense.dims[0] === 640 && dense.dims[1] === 360,
    JSON.stringify(dense.dims));
  // Before the fix: 256 source px across the region (2.5× upscale).
  H.check('the region gets >= 1.25 source px per output px (raster supersample)',
    dense.regionSrcW >= 640 * 1.25 - 1 && dense.regionSrcH >= 360 * 1.25 - 1,
    JSON.stringify({ srcW: dense.srcW, srcH: dense.srcH, regionSrcW: dense.regionSrcW, regionSrcH: dense.regionSrcH }));
  // Before the fix the region measured 0.82 of the full view's sharpness.
  H.check('the region is as sharp as the same part of a full-view export at that scale',
    dense.sharpRegion >= 0.93 * dense.sharpFull,
    JSON.stringify({ region: dense.sharpRegion.toFixed(2), full: dense.sharpFull.toFixed(2) }));

  // --- 2. full-view exports keep their source size ---
  const fullView = await page.evaluate(async () => {
    const { captureSceneToPng } = await import('./render/index.js');
    const rx = window.__rx;
    const view = document.getElementById('view');
    const aspect = view.clientWidth / view.clientHeight;
    // The long-standing plan: fill the output at 1.25×, the source capped at
    // the output's long edge × 1.25.
    const expected = (w, h) => {
      let sw = Math.ceil(Math.max(w, h * aspect) * 1.25);
      let sh = Math.ceil(sw / aspect);
      const cap = Math.ceil(Math.max(w, h) * 1.25);
      if (sw > cap || sh > cap) {
        const k = cap / Math.max(sw, sh);
        sw = Math.floor(sw * k);
        sh = Math.floor(sh * k);
      }
      return [sw, sh];
    };
    const out = [];
    for (const [w, h] of [[800, 600], [600, 600], [1000, 500]]) {
      const { sizes } = await rx.sizesDuring(() => captureSceneToPng({ width: w, height: h }));
      out.push({ size: [w, h], got: sizes[sizes.length - 1], want: expected(w, h) });
    }
    return out;
  });
  H.check('full-view exports render the same source size as before',
    fullView.every((r) => r.got[0] === r.want[0] && r.got[1] === r.want[1]), JSON.stringify(fullView));

  // --- 3. a region beyond the one-pass budget renders tiled over the crop only ---
  // Rendered twice: at 0.25 GiB of GPU memory (a raster surface of at most
  // 16.7 Mpx: the ~5000-px-wide source of this region does not fit, its crop
  // does) and at 8 GiB (one pass). Also in the cel style, whose outline width
  // is in world units: a tile is a setViewOffset sub-window, and its lines
  // came out several times thinner than in the one-pass render.
  const tiledVsSingle = () => page.evaluate(async () => {
    const { captureSceneToPng } = await import('./render/index.js');
    const { setPanelPref } = await import('./ui/panels/PanelManager.js');
    const rx = window.__rx;
    const opts = { width: 1280, height: 720, crop: rx.region(0.32), transparent: true };
    const messages = [];
    const origInfo = console.info;
    console.info = (...a) => { messages.push(a.join(' ')); origInfo.apply(console, a); };
    let tiled; let single; let tileSizes;
    try {
      setPanelPref('exportGpuMemoryGiB', 0.25);
      const t = await rx.sizesDuring(() => captureSceneToPng(opts));
      tileSizes = t.sizes;
      tiled = await rx.decode(t.result);
      setPanelPref('exportGpuMemoryGiB', 8);
      single = await rx.decode(await captureSceneToPng(opts));
    } finally {
      console.info = origInfo;
      setPanelPref('exportGpuMemoryGiB', 1);
    }
    const a = tiled.ctx.getImageData(0, 0, tiled.width, tiled.height).data;
    const b = single.ctx.getImageData(0, 0, single.width, single.height).data;
    let differ = 0;
    let content = 0;
    for (let i = 0; i < a.length; i += 4) {
      let d = 0;
      for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(a[i + k] - b[i + k]));
      if (d > 40) differ += 1;
      if (a[i + 3] > 0) content += 1;
    }
    const px = a.length / 4;
    return {
      tiledMsg: messages.find((m) => m.includes('tiles of')) || null,
      tileSizes,
      differ: differ / px,
      content: content / px,
    };
  });
  for (const style of ['default', 'cel']) {
    if (style === 'cel') {
      await H.setSelect(page, 'renderStyleMenu', 'cel');
      await page.waitForTimeout(500);
    }
    const r = await tiledVsSingle();
    if (style === 'default') {
      H.check('a region beyond the one-pass budget renders in one tile covering just its crop',
        /\(its \d+x\d+ crop\) in 1x1 tiles of/.test(r.tiledMsg || ''), JSON.stringify(r.tiledMsg));
      H.check('that tile is about the output × 1.25, not the whole source',
        r.tileSizes.every(([w, h]) => w <= 1280 * 1.25 + 40 && h <= 720 * 1.25 + 40),
        JSON.stringify(r.tileSizes));
    }
    H.check(`${style} style: the tiled region has content`, r.content > 0.5, JSON.stringify({ content: r.content }));
    // Cel lines in a tile were 7 % of the pixels off before (thinner).
    H.check(`${style} style: the tiled region matches its one-pass render`, r.differ <= 0.005,
      JSON.stringify({ differ: r.differ }));
  }

  // --- 4. exportOnePassScale accounts for the crop ---
  const onePass = await page.evaluate(async () => {
    const { exportOnePassScale } = await import('./render/ImageExportModule.js');
    const { app } = await import('./state/store.js');
    const rx = window.__rx;
    const gl = app.renderer.getContext();
    const glMaxDim = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096,
      gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096, 8192);
    const maxPixels = (1 << 30) / 16; // raster, the default 1 GiB budget
    const view = document.getElementById('view');
    const aspect = view.clientWidth / view.clientHeight;
    const fullW = 1000;
    const fullH = Math.round(fullW / aspect);
    const sw = Math.ceil(fullW * 1.25);
    const sh = Math.ceil(sw / aspect);
    return {
      full: exportOnePassScale({ width: fullW, height: fullH }),
      fullWant: Math.min(glMaxDim / sw, glMaxDim / sh, Math.sqrt(maxPixels / (sw * sh))),
      // A region rendered at 1280×720: one pass while its own rect fits.
      region: exportOnePassScale({ width: 1280, height: 720, crop: rx.region(0.32) }),
      regionWant: Math.min(glMaxDim / (1600 + 16), glMaxDim / (900 + 16), Math.sqrt(maxPixels / (1616 * 916))),
    };
  });
  H.check('exportOnePassScale of a full view is unchanged',
    Math.abs(onePass.full - onePass.fullWant) < 1e-9, JSON.stringify(onePass));
  H.check('exportOnePassScale of a region measures the crop\'s own source rect',
    Math.abs(onePass.region - onePass.regionWant) < onePass.regionWant * 0.01, JSON.stringify(onePass));

  H.check('no console/page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
