import { test, expect, type Page } from './fixtures';

/**
 * Barra promocional (FloatingPromoAlert) no desktop.
 *
 * Os testes de largura em responsive.spec.ts só detectam overflow horizontal.
 * Estes aqui medem sobreposição de verdade: qual elemento recebe o clique no
 * centro dos controles do Hero e se o rodapé fica inteiro acima da barra.
 *
 * O projeto padrão emula um Pixel 7 (mobile + toque); aqui usamos desktop.
 */
test.use({ isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

const BAR = '[data-floating-promo]';

async function openWithPromo(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto('/?ref=consultor01');
  await expect(page.locator(BAR)).toHaveClass(/is-visible/);
}

/** Rola até logo depois do Hero e espera o aviso terminar a animação de entrada. */
async function scrollPastHero(page: Page) {
  await page.evaluate(() => {
    const hero = document.getElementById('hero')!;
    window.scrollTo(0, hero.offsetTop + hero.offsetHeight + 40);
  });
  await expect(page.locator(BAR)).not.toHaveClass(/hidden-by-(hero|section)/);
  await expect
    .poll(async () => page.locator(BAR).evaluate((el) => {
      const cs = getComputedStyle(el);
      const identity = cs.transform === 'none' || cs.transform === 'matrix(1, 0, 0, 1, 0, 0)';
      return `${cs.opacity}|${identity ? 'identity' : cs.transform}|${cs.visibility}`;
    }))
    .toBe('1|identity|visible');
}

/** Elemento que recebe o clique no centro de `selector` (ou null). */
async function hitAtCenter(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) return { found: false, ok: false, hit: null as string | null };
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      found: true,
      inViewport: y >= 0 && y <= window.innerHeight,
      ok: !!hit && (el === hit || el.contains(hit)),
      hit: hit ? `${hit.tagName.toLowerCase()}.${String((hit as HTMLElement).className).slice(0, 60)}` : null,
    };
  }, selector);
}

test.describe('barra promocional não cobre os controles do Hero', () => {
  for (const [width, height] of [
    [900, 600],
    [1425, 767],
  ] as const) {
    test(`no topo da home em ${width}x${height} o clique no centro cai no botão do Hero e na seta`, async ({ page }) => {
      await openWithPromo(page, width, height);
      await page.evaluate(() => window.scrollTo(0, 0));

      // Espera a transição de saída (0,3 s) e o clique deixar de ser interceptado.
      await expect
        .poll(async () => (await hitAtCenter(page, '#hero .hero-cta a.btn')).ok, { timeout: 5000 })
        .toBe(true);
      const cta = await hitAtCenter(page, '#hero .hero-cta a.btn');
      expect(cta.found).toBe(true);
      expect(cta.ok, `o clique no botão caiu em ${cta.hit}`).toBe(true);

      const cue = await hitAtCenter(page, '#hero .scroll-cue');
      expect(cue.found).toBe(true);
      if (cue.inViewport) expect(cue.ok, `o clique na seta caiu em ${cue.hit}`).toBe(true);

      // Clique real, com checagem de que nada intercepta o ponteiro.
      await page.locator('#hero .hero-cta a.btn').click({ trial: true });
    });
  }

  test('depois de passar do Hero a barra aparece de novo', async ({ page }) => {
    await openWithPromo(page, 1425, 767);
    await page.evaluate(() => {
      const hero = document.getElementById('hero')!;
      window.scrollTo(0, hero.offsetTop + hero.offsetHeight + 40);
    });
    await expect(page.locator(BAR)).not.toHaveClass(/hidden-by-hero/);
    await expect(page.locator(BAR)).toBeVisible();
    await expect
      .poll(async () => Number(await page.locator(BAR).evaluate((el) => getComputedStyle(el).opacity)))
      .toBe(1);
  });
});

test.describe('the end of the page is never covered by the alert', () => {
  /** Instant jump to the bottom (the page uses smooth scrolling) and wait for the alert to settle. */
  async function jumpToEnd(page: Page) {
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await expect(page.locator(BAR)).toHaveClass(/hidden-by-section/);
    await expect
      .poll(async () => page.locator(BAR).evaluate((el) => getComputedStyle(el).visibility))
      .toBe('hidden');
  }

  for (const [width, height] of [
    [390, 844],
    [899, 700],
    [900, 650],
    [1099, 650],
    [1100, 650],
    [1425, 767],
  ] as const) {
    test(`at ${width}x${height} the footer text is fully visible and receives the tap`, async ({ page }) => {
      await openWithPromo(page, width, height);
      await jumpToEnd(page);
      for (const selector of ['.footer-copy', '.footer-disclaimers p']) {
        const hit = await hitAtCenter(page, selector);
        expect(hit.found, selector).toBe(true);
        expect(hit.inViewport, `${selector} is inside the window`).toBe(true);
        expect(hit.ok, `a tap on ${selector} landed on ${hit.hit}`).toBe(true);
      }
    });
  }

  test('the footer reserves no extra height for the alert', async ({ page }) => {
    await openWithPromo(page, 1100, 700);
    await scrollPastHero(page);
    const padWithAlert = await page.locator('footer.footer').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
    await page.locator('[data-close-promo-alert]').click();
    await expect(page.locator(BAR)).toHaveClass(/hidden/);
    const padWithoutAlert = await page.locator('footer.footer').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
    expect(padWithAlert).toBe(padWithoutAlert);
  });
});

test.describe('hide and show of the alert', () => {
  test('it fades out in steps when a covered section enters the screen', async ({ page }) => {
    await openWithPromo(page, 1425, 767);
    await scrollPastHero(page);
    const opacities = await page.evaluate(async () => {
      const el = document.querySelector('[data-floating-promo]')!;
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      const seen: number[] = [];
      const start = performance.now();
      while (performance.now() - start < 800) {
        seen.push(Number(getComputedStyle(el).opacity));
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return seen;
    });
    expect(opacities.some((o) => o > 0.05 && o < 0.95), `opacity went 1 to 0 without a middle step: ${opacities.join(' ')}`).toBe(true);
    expect(opacities.at(-1)).toBe(0);
  });

  test('the alert stays hidden while one covered section is still on screen after another one left', async ({ page }) => {
    // Tall window so that the price section and the footer are on screen together.
    await openWithPromo(page, 1425, 2500);
    const settle = () =>
      page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 150)))),
      );
    const rects = () =>
      page.evaluate(() => {
        const preco = document.querySelector('#preco')!.getBoundingClientRect();
        const footer = document.querySelector('footer.footer')!.getBoundingClientRect();
        return { precoTop: preco.top, precoBottom: preco.bottom, footerTop: footer.top, height: window.innerHeight };
      });

    // Both sections on screen: price bottom 300px below the top of the window.
    await page.evaluate(() => {
      const bottom = document.querySelector('#preco')!.getBoundingClientRect().bottom + window.scrollY;
      window.scrollTo({ top: bottom - 300, behavior: 'instant' });
    });
    await settle();
    const both = await rects();
    expect(both.precoBottom, JSON.stringify(both)).toBeGreaterThan(0);
    expect(both.footerTop, JSON.stringify(both)).toBeLessThan(both.height);
    await expect(page.locator(BAR)).toHaveClass(/hidden-by-section/);

    // The price section leaves, the footer stays: the alert must stay hidden.
    await page.evaluate(() => {
      const bottom = document.querySelector('#preco')!.getBoundingClientRect().bottom + window.scrollY;
      window.scrollTo({ top: bottom + 100, behavior: 'instant' });
    });
    await settle();
    const footerOnly = await rects();
    expect(footerOnly.precoBottom, JSON.stringify(footerOnly)).toBeLessThan(0);
    expect(footerOnly.footerTop, JSON.stringify(footerOnly)).toBeLessThan(footerOnly.height);
    await expect(page.locator(BAR)).toHaveClass(/hidden-by-section/);
    await expect
      .poll(async () => page.locator(BAR).evaluate((el) => getComputedStyle(el).visibility))
      .toBe('hidden');
  });

  test('scroll events are coalesced into one hero layout read per frame', async ({ page }) => {
    await openWithPromo(page, 1425, 767);
    const reads = await page.evaluate(async () => {
      const hero = document.getElementById('hero')!;
      const original = hero.getBoundingClientRect.bind(hero);
      let calls = 0;
      hero.getBoundingClientRect = () => {
        calls += 1;
        return original();
      };
      for (let i = 0; i < 60; i += 1) window.dispatchEvent(new Event('scroll'));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return calls;
    });
    expect(reads).toBeLessThanOrEqual(2);
  });
});

test.describe('faixa de 900 a 1099 px e mobile', () => {
  test('a partir de 1100 px é barra de uma linha encostada na base, de largura total', async ({ page }) => {
    for (const w of [1100, 1199, 1200, 1425]) {
      await openWithPromo(page, w, 767);
      await scrollPastHero(page);
      const m = await page.locator(`${BAR} .promo-alert-card`).evaluate((card) => {
        const r = card.getBoundingClientRect();
        return { left: r.left, width: r.width, height: r.height, bottom: r.bottom, vh: window.innerHeight, vw: window.innerWidth };
      });
      expect(m.left, `w=${w}`).toBe(0);
      expect(m.width, `w=${w}`).toBe(m.vw);
      expect(m.height, `w=${w}`).toBeLessThanOrEqual(72);
    }
  });

  for (const w of [900, 920, 960, 1099]) {
    test(`em ${w}px o aviso é o cartão da main (não a barra quebrada em várias linhas)`, async ({ page }) => {
      await openWithPromo(page, w, 800);
      await scrollPastHero(page);
      const m = await page.locator(`${BAR} .promo-alert-card`).evaluate((card) => {
        const r = card.getBoundingClientRect();
        return { width: r.width, vw: window.innerWidth };
      });
      expect(m.width).toBeLessThanOrEqual(380);
      expect(m.width).toBeLessThan(m.vw);
    });
  }

  test('at 390 px the alert is a card with equal side margins and the footer clears the sticky CTA', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?ref=consultor01');
    await expect(page.locator(BAR)).toHaveClass(/is-visible/);
    const m = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('[data-floating-promo] .promo-alert-card')!.getBoundingClientRect();
      return {
        marginLeft: card.left,
        marginRight: document.documentElement.clientWidth - card.right,
        stickyHeight: document.querySelector<HTMLElement>('.sticky-cta')!.getBoundingClientRect().height,
        footerPad: parseFloat(getComputedStyle(document.querySelector('footer.footer')!).paddingBottom),
      };
    });
    expect(m.marginLeft).toBeGreaterThan(0);
    expect(m.marginLeft).toBeCloseTo(m.marginRight, 0);
    // The footer keeps padding at least as tall as the fixed bottom CTA, so its last line clears the bar.
    expect(m.footerPad).toBeGreaterThanOrEqual(m.stickyHeight);
  });
});

test.describe('Eligibility: estado marcado de "Tenho 18 anos ou mais"', () => {
  test('a seta usa a cor escura do texto e tem contraste mínimo sobre o amarelo', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    const btn = page.locator('[data-elig="18mais"]');
    await btn.scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 120);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    const c = await btn.evaluate((el) => {
      const svgPath = el.querySelector('svg path')!;
      const cs = getComputedStyle(el);
      return {
        text: cs.color,
        bg: cs.backgroundColor,
        arrow: getComputedStyle(svgPath).stroke,
      };
    });
    expect(c.arrow).toBe(c.text);

    const lum = (rgb: string) => {
      const [r, g, b] = rgb.match(/\d+/g)!.slice(0, 3).map(Number).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [l1, l2] = [lum(c.arrow), lum(c.bg)].sort((a, b) => b - a);
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe('Eligibility: cancela levantada', () => {
  for (const width of [1280, 390]) {
    test(`em ${width}px o braço levantado não cruza os botões de idade`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      const btn = page.locator('[data-elig="18mais"]');
      await btn.scrollIntoViewIfNeeded();
      await page.mouse.wheel(0, 120);
      await btn.click();
      await expect(page.locator('.elig-widget')).toHaveClass(/gate-open/);
      await page.mouse.move(2, 2); // tira o ponteiro do cartão (sem inclinação 3D)
      await page.waitForTimeout(1200); // transição do braço (0,65 s)
      const m = await page.evaluate(() => {
        const arm = document.querySelector('.gate-arm')!.getBoundingClientRect();
        const bottoms = [...document.querySelectorAll('.elig-btn')].map((b) => b.getBoundingClientRect().bottom);
        return { armTop: arm.top, lowestButtonBottom: Math.max(...bottoms) };
      });
      expect(m.armTop, JSON.stringify(m)).toBeGreaterThanOrEqual(m.lowestButtonBottom);
    });
  }
});

test.describe('mobile 360 x 767: fixed bars never cover the eligibility buttons', () => {
  test.use({ viewport: { width: 360, height: 767 }, isMobile: true, hasTouch: true });

  const KEYS = ['18mais', '15a17', 'lt15'] as const;
  /** Distances of the button center from the top of the window, from just under the top bar to just above the sticky CTA. */
  const POSITIONS = [100, 300, 500, 600, 680] as const;

  test.beforeEach(async ({ page }) => {
    await page.goto('/?ref=consultor01');
    await expect(page.locator(BAR)).toHaveClass(/is-visible/);
  });

  for (const key of KEYS) {
    test(`a tap on "${key}" lands on the button at every scroll position`, async ({ page }) => {
      const selector = `[data-elig="${key}"]`;
      for (const y of POSITIONS) {
        await page.evaluate(
          ([sel, top]) => {
            const r = document.querySelector(sel as string)!.getBoundingClientRect();
            window.scrollTo({ top: window.scrollY + r.top + r.height / 2 - (top as number), behavior: 'instant' });
          },
          [selector, y] as const,
        );
        // The page reacts to the jump one frame later: it drops "hidden-by-hero" first and hides
        // the alert for the widget right after. A read taken before that frame passes on the old
        // state, and the next one can land between the two steps, so wait for the settled state.
        await expect(page.locator(BAR)).toHaveClass(/hidden-by-section/);
        await expect
          .poll(async () => (await hitAtCenter(page, selector)).ok, {
            message: `button ${key} with its center ${y}px from the top`,
            timeout: 3000,
          })
          .toBe(true);
        const hit = await hitAtCenter(page, selector);
        expect(hit.inViewport, `button ${key} is inside the window at y=${y}`).toBe(true);
        expect(hit.ok, `a tap on ${key} at y=${y} landed on ${hit.hit}`).toBe(true);
      }
    });
  }

  test('a real touch tap presses each button at the height where the alert card would sit', async ({ page }) => {
    for (const key of KEYS) {
      const selector = `[data-elig="${key}"]`;
      await page.evaluate((sel) => {
        const r = document.querySelector(sel)!.getBoundingClientRect();
        window.scrollTo({ top: window.scrollY + r.top + r.height / 2 - 600, behavior: 'instant' });
      }, selector);
      await expect.poll(async () => (await hitAtCenter(page, selector)).ok, { timeout: 3000 }).toBe(true);
      const box = (await page.locator(selector).boundingBox())!;
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.locator(selector)).toHaveAttribute('aria-pressed', 'true');
    }
  });

  test.describe('sticky CTA bar', () => {
    const STICKY = '.sticky-cta';
    const STICKY_LINK = '.sticky-cta a';

    test('while hidden the link is out of the Tab order and the accessibility tree', async ({ page }) => {
      // On load the visitor is still in the hero: the bar is hidden.
      await expect(page.locator(STICKY)).not.toHaveClass(/visible/);
      await expect(page.locator(STICKY)).toHaveCSS('visibility', 'hidden');
      await expect(page.locator(STICKY).getByRole('link')).toHaveCount(0);
      await page.locator(STICKY_LINK).evaluate((el: HTMLElement) => el.focus());
      expect(await page.evaluate(() => document.activeElement === document.querySelector('.sticky-cta a'))).toBe(false);
    });

    test('Tab from the last footer control does not land on the hidden bar', async ({ page }) => {
      // The bar follows the footer in the DOM and hides over it, so the hidden link would be the next Tab stop.
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await expect(page.locator(STICKY)).toHaveCSS('visibility', 'hidden');
      const lastFooterControl = await page.evaluate(() => {
        const link = document.querySelector('.sticky-cta a')!;
        const controls = [...document.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, select, textarea')].filter(
          (el) => el !== link && !el.closest('.sticky-cta') && el.offsetParent !== null && !(link.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
        );
        const last = controls.at(-1)!;
        last.focus();
        return { tag: last.tagName, focused: document.activeElement === last };
      });
      expect(lastFooterControl.focused).toBe(true);
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement === document.querySelector('.sticky-cta a'))).toBe(false);
    });

    test('while visible the link is focusable and in the accessibility tree', async ({ page }) => {
      await page.evaluate(() => {
        const hero = document.getElementById('hero')!;
        window.scrollTo({ top: hero.offsetTop + hero.offsetHeight + 500, behavior: 'instant' });
      });
      await expect(page.locator(STICKY)).toHaveClass(/visible/);
      await expect(page.locator(STICKY)).toHaveCSS('visibility', 'visible');
      await expect(page.locator(STICKY).getByRole('link')).toHaveCount(1);
      await page.locator(STICKY_LINK).evaluate((el: HTMLElement) => el.focus());
      expect(await page.evaluate(() => document.activeElement === document.querySelector('.sticky-cta a'))).toBe(true);
    });

    test('it is hidden again over the eligibility buttons, and then out of the Tab order', async ({ page }) => {
      await page.evaluate(() => {
        const hero = document.getElementById('hero')!;
        window.scrollTo({ top: hero.offsetTop + hero.offsetHeight + 500, behavior: 'instant' });
      });
      await expect(page.locator(STICKY)).toHaveClass(/visible/);
      await page.evaluate(() => document.querySelector('.elig-widget')!.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await expect(page.locator(STICKY)).not.toHaveClass(/visible/);
      await expect(page.locator(STICKY)).toHaveCSS('visibility', 'hidden');
      await expect(page.locator(STICKY).getByRole('link')).toHaveCount(0);
    });

    test('it fades out before visibility flips, and flips without delay when motion is reduced', async ({ page }) => {
      const sample = () =>
        page.evaluate(async () => {
          const bar = document.querySelector<HTMLElement>('.sticky-cta')!;
          const hero = document.getElementById('hero')!;
          window.scrollTo({ top: hero.offsetTop + hero.offsetHeight + 500, behavior: 'instant' });
          while (!bar.classList.contains('visible')) await new Promise((resolve) => requestAnimationFrame(resolve));
          await new Promise((resolve) => setTimeout(resolve, 600));
          bar.classList.remove('visible');
          const seen: string[] = [];
          const start = performance.now();
          while (performance.now() - start < 700) {
            const cs = getComputedStyle(bar);
            seen.push(`${cs.visibility}:${Number(cs.opacity).toFixed(2)}`);
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          return seen;
        });

      const withMotion = await sample();
      expect(withMotion.some((v) => v.startsWith('visible:') && v !== 'visible:1.00' && v !== 'visible:0.00'), withMotion.join(' ')).toBe(true);
      expect(withMotion.at(-1)).toBe('hidden:0.00');

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.reload();
      const reduced = await sample();
      // The global reduced-motion rule shortens transitions to about 0.01 ms, so a frame or two may pass; the 0.35 s delay must not.
      expect(reduced.findIndex((v) => v.startsWith('hidden:')), reduced.join(' ')).toBeLessThan(5);
      expect(reduced.some((v) => v !== 'visible:1.00' && v !== 'hidden:0.00'), reduced.join(' ')).toBe(false);
    });
  });
});
