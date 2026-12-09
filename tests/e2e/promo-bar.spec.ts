import { test, expect, type Page } from '@playwright/test';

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

test.describe('rodapé fica inteiro acima da barra no fim da página', () => {
  async function copyrightGap(page: Page) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    // Estabiliza: scroll no fim, preço fora da tela, barra visível e sem transição.
    await expect(page.locator(BAR)).not.toHaveClass(/hidden-by-(hero|section)/);
    await expect
      .poll(async () => Number(await page.locator(BAR).evaluate((el) => getComputedStyle(el).opacity)))
      .toBe(1);
    return page.evaluate((barSel) => {
      const bar = document.querySelector<HTMLElement>(barSel)!;
      const card = bar.querySelector<HTMLElement>('.promo-alert-card')!;
      const copy = document.querySelector<HTMLElement>('.footer-copy')!;
      const b = card.getBoundingClientRect();
      const c = copy.getBoundingClientRect();
      return {
        barTop: Math.round(b.top),
        barLeft: Math.round(b.left),
        barWidth: Math.round(b.width),
        barHeight: Math.round(b.height),
        copyTop: Math.round(c.top),
        copyBottom: Math.round(c.bottom),
        innerHeight: window.innerHeight,
      };
    }, BAR);
  }

  for (const [width, height] of [
    [900, 650],
    [920, 650],
    [960, 650],
    [1099, 650],
    [1100, 650],
    [1425, 767],
  ] as const) {
    test(`copyright inteiro e acima da barra em ${width}x${height}`, async ({ page }) => {
      await openWithPromo(page, width, height);
      const m = await copyrightGap(page);
      // Linha do copyright visível por inteiro dentro da janela...
      expect(m.copyTop).toBeGreaterThanOrEqual(0);
      expect(m.copyBottom).toBeLessThanOrEqual(m.innerHeight);
      // ...e sem ser coberta: se a barra/cartão cobre a largura do texto, o fim do texto fica acima do topo.
      const copyCoveredByCard =
        m.barLeft <= 40 + 300 && m.barLeft + m.barWidth >= 40 && m.copyBottom > m.barTop;
      expect(copyCoveredByCard, JSON.stringify(m)).toBe(false);
    });
  }

  test('a folga acompanha a altura da barra depois de redimensionar a janela', async ({ page }) => {
    await openWithPromo(page, 1425, 767);
    // Janela larga (barra de uma linha) → estreita (cartão ou barra mais alta) → larga de novo.
    for (const w of [900, 1425, 1099, 1100, 960]) {
      await page.setViewportSize({ width: w, height: 650 });
      const m = await copyrightGap(page);
      const covered = m.barLeft <= 340 && m.barLeft + m.barWidth >= 40 && m.copyBottom > m.barTop;
      expect(covered, `w=${w} ${JSON.stringify(m)}`).toBe(false);
    }
  });

  test('a folga acompanha a altura real mesmo quando a barra fica mais alta que o previsto', async ({ page }) => {
    // Simula fonte maior / texto mais longo: barra bem mais alta que a de 64 px.
    await openWithPromo(page, 1425, 767);
    await page.addStyleTag({ content: '.floating-promo-alert .promo-alert-card { padding-block: 1.6rem !important; }' });
    const m = await copyrightGap(page);
    expect(m.barHeight).toBeGreaterThan(90);
    expect(m.copyBottom, JSON.stringify(m)).toBeLessThanOrEqual(m.barTop);
  });

  test('ao fechar o aviso a folga extra some e o rodapé volta ao normal', async ({ page }) => {
    await openWithPromo(page, 1100, 700);
    await scrollPastHero(page);
    const padWith = await page.locator('footer.footer').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
    await page.locator('[data-close-promo-alert]').click();
    await expect(page.locator(BAR)).toHaveClass(/hidden/);
    await expect
      .poll(async () => page.locator('footer.footer').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom)))
      .toBeLessThan(padWith);
    const padWithout = await page.locator('footer.footer').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
    expect(padWithout).toBeCloseTo(2.6 * 16, 0);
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

  test('em 390 px o aviso continua como na main: cartão com margem de 12 px e rodapé sem folga extra', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?ref=consultor01');
    await expect(page.locator(BAR)).toHaveClass(/is-visible/);
    const m = await page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>('[data-floating-promo]')!;
      const cs = getComputedStyle(bar);
      return {
        left: cs.left,
        right: cs.right,
        footerPad: parseFloat(getComputedStyle(document.querySelector('footer.footer')!).paddingBottom),
      };
    });
    expect(m.left).toBe('12px');
    expect(m.right).toBe('12px');
    // 5,2rem: folga do CTA fixo mobile do rodapé (< 768 px), sem soma da folga do aviso
    expect(m.footerPad).toBeCloseTo(5.2 * 16, 0);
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
    expect(c.arrow).toBe('rgb(11, 18, 32)');
    expect(c.text).toBe('rgb(11, 18, 32)');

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
