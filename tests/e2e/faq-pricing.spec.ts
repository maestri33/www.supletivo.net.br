import { test, expect, type Page } from '@playwright/test';

const PAYMENT_QUESTION = 'Quais são as formas de pagamento?';

function readPrices(page: Page) {
  return page.evaluate((question) => {
    const read = (root: Element | null | undefined, selector: string) =>
      root?.querySelector(selector)?.textContent?.trim() || null;
    const item = [...document.querySelectorAll('details[data-faq]')].find(
      (details) => details.querySelector('h3')?.textContent?.trim() === question,
    );
    const hero = document.querySelector('.hero');
    const graph = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(
      (script) => JSON.parse(script.textContent || '{}')['@graph'] ?? [],
    );
    const structured = graph
      .flatMap((node) => (node['@type'] === 'FAQPage' ? node.mainEntity : []))
      .find((entry) => entry.name === question);
    return {
      faq: [read(item, '[data-price-card-line]'), read(item, '[data-price-pix-val]')],
      hero: [read(hero, '[data-price-card-line]'), read(hero, '[data-price-pix-val]')],
      structured: (structured?.acceptedAnswer?.text as string | undefined) ?? null,
    };
  }, PAYMENT_QUESTION);
}

test.describe('preço na resposta da FAQ', () => {
  test('resposta sobre pagamento mostra o mesmo preço do Hero', async ({ page }) => {
    await page.goto('/');
    await expect
      .poll(async () => {
        const prices = await readPrices(page);
        return prices.faq.every(Boolean) && String(prices.faq) === String(prices.hero) ? 'same' : JSON.stringify(prices);
      })
      .toBe('same');
  });

  test('dados estruturados da FAQ citam o mesmo preço do Hero', async ({ page }) => {
    await page.goto('/');
    await expect
      .poll(async () => {
        const prices = await readPrices(page);
        const quoted = prices.hero.every((value) => value && prices.structured?.includes(value));
        return prices.structured === null || quoted ? 'same' : JSON.stringify(prices);
      })
      .toBe('same');
  });
});
