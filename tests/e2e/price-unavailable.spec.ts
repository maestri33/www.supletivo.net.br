import { test, expect } from '@playwright/test';

// With no live quote the Worker swaps each [data-price-unavailable] block whole (src/lib/edge-pricing.ts).
// A price hook outside such a block would get the placeholder dropped into the middle of its sentence.
const SENTENCE_HOOKS = [
  '[data-price-card-line]',
  '[data-price-pix-val]',
  '[data-price-per-month]',
  '[data-price-card-total]',
  '[data-price-old-val]',
  '[data-price-digits]',
  '[data-price-sr]',
  '[data-price-savings]',
].join(', ');

const PAGES = ['/', '/eja-a-distancia/', '/ensino-fundamental/', '/supletivo-online/', '/terminar-ensino-medio/'];

for (const path of PAGES) {
  test(`${path}: every price inside a sentence sits in a block with a no-quote fallback`, async ({ page }) => {
    await page.goto(path);
    const loose = await page.evaluate(
      (selector) =>
        [...document.querySelectorAll(selector)]
          // The floating promo alert is built in the browser only when a quote exists, and hidden otherwise.
          .filter((hook) => !hook.closest('[data-price-unavailable], [data-floating-promo]'))
          .map((hook) => hook.parentElement?.outerHTML.slice(0, 160) ?? hook.outerHTML),
      SENTENCE_HOOKS,
    );
    expect(loose).toEqual([]);
  });
}
