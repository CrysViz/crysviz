// The colour picker's RGB and HEX boxes (ui/ColorPickerModule.js,
// .cv-colorpicker-input-field in sceneWidgets.css) stay inside the picker:
// at its own width (170 px), in a column narrower than that, and in a real
// popover (the background picker). An input is ~20 characters wide by default
// and a flex item does not shrink below that, so both boxes ran ~90 px past
// the picker's right edge. A full RGB value still fits its box.
'use strict';
const H = require('../harness');

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);

  const sizes = await page.evaluate(async () => {
    const { createColorPicker } = await import('./ui/ColorPickerModule.js');
    const out = [];
    for (const width of [400, 170, 140]) {
      const host = document.createElement('div');
      host.style.cssText = `position:fixed;left:10px;top:10px;width:${width}px;z-index:99999`;
      document.body.appendChild(host);
      const picker = createColorPicker('#336699', () => {});
      host.appendChild(picker.element);
      const rgb = /** @type {HTMLInputElement} */ (picker.element.querySelector('.cv-colorpicker-input-field'));
      rgb.value = '255, 255, 255';
      await new Promise((res) => requestAnimationFrame(res));
      const box = picker.element.getBoundingClientRect();
      const fields = [...picker.element.querySelectorAll('.cv-colorpicker-input-field')].map((i) => Math.round(i.getBoundingClientRect().right));
      out.push({
        width, pickerRight: Math.round(box.right), fields,
        rgbWhole: rgb.scrollWidth <= rgb.clientWidth + 1, overflow: picker.element.scrollWidth - picker.element.clientWidth,
      });
      host.remove();
    }
    return out;
  });
  for (const s of sizes) {
    H.check(`in a ${s.width} px column: the RGB and HEX boxes end inside the picker`,
      s.fields.every((r) => r <= s.pickerRight + 0.5) && s.overflow <= 0, JSON.stringify(s));
  }
  const own = sizes.find((s) => s.width === 400);
  H.check('at the picker\'s own width, "255, 255, 255" fits its box', own.rgbWhole, JSON.stringify(own));

  // The background picker: a real popover around the same picker.
  await page.evaluate(async () => (await import('./ui/BackgroundPicker.js')).setBackgroundDotVisible(true));
  await page.waitForTimeout(200);
  await H.clickById(page, 'backgroundDot');
  await page.waitForTimeout(300);
  const popover = await page.evaluate(() => {
    const panel = document.querySelector('.cv-background-picker-panel');
    const picker = panel?.querySelector('.cv-colorpicker');
    if (!panel || !picker) return null;
    const right = Math.min(panel.getBoundingClientRect().right, picker.getBoundingClientRect().right);
    return {
      right: Math.round(right),
      fields: [...picker.querySelectorAll('.cv-colorpicker-input-field')].map((i) => Math.round(i.getBoundingClientRect().right)),
    };
  });
  H.check('the background picker: its RGB and HEX boxes end inside the popover',
    !!popover && popover.fields.length === 2 && popover.fields.every((r) => r <= popover.right + 0.5), JSON.stringify(popover));

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
