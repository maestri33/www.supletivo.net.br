// @vitest-environment node
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatBRL } from '../../src/lib/commercial-pricing';
import { rewritePricedText } from '../../src/lib/edge-pricing';
import worker from '../../src/worker';

const QUOTE = {
  pix: '1615.00',
  card: { installments: 12, installment: '159.90', total: '1918.80' },
  promo_pix: '999.00',
  promo_card: null,
  anchor_full: '1615.00',
};

const FILES = ['llms.txt', 'llms-full.txt'].map(name => ({
  name,
  text: readFileSync(new URL(`../../public/${name}`, import.meta.url), 'utf8'),
}));

const amounts = (text: string) => text.match(/R\$\s*[\d.,]*\d/g) ?? [];
const QUOTED = [159.9, 1918.8, 999, 616, 1615].map(formatBRL);

function assets(text: string) {
  return {
    fetch: vi.fn().mockResolvedValue(new Response(text, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
        'Content-Length': String(new TextEncoder().encode(text).length),
      },
    })),
  };
}

describe('price quoted in llms.txt and llms-full.txt', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(FILES)('$name quotes only amounts of the live quote', ({ text }) => {
    const output = rewritePricedText(text, QUOTE, null);

    expect(amounts(text).length).toBeGreaterThan(0);
    expect(amounts(output)).toHaveLength(amounts(text).length);
    for (const amount of amounts(output)) expect(QUOTED).toContain(amount);
    expect(output).toContain(`de ${formatBRL(159.9)} sem juros no cartão`);
    expect(output).not.toMatch(/99,00|1\.188/);
  });

  it('llms-full.txt quotes the card total of the live quote in both places', () => {
    const output = rewritePricedText(FILES[1].text, QUOTE, null);

    expect(output).toContain(`12 parcelas de ${formatBRL(159.9)}`);
    expect(output).toContain(`(total: ${formatBRL(1918.8)})`);
    expect(output).toContain(`(total de ${formatBRL(1918.8)})`);
  });

  it.each(FILES)('$name carries no amount without a quote and keeps every other line', ({ text }) => {
    const output = rewritePricedText(text, null, null);
    const before = text.split('\n');
    const after = output.split('\n');

    expect(output).not.toContain('R$');
    expect(after).toHaveLength(before.length);
    before.forEach((line, i) => {
      if (/R\$\s*\d/.test(line)) expect(after[i]).toMatch(/Condições temporariamente indisponíveis\.\r?$/);
      else expect(after[i]).toBe(line);
    });
  });

  it('keeps the list label of a line without a quote', () => {
    const output = rewritePricedText(FILES[1].text, null, null);

    expect(output).toContain('- **Preço Parcelado**: Condições temporariamente indisponíveis.');
  });

  it.each(FILES)('the Worker serves $name with the live quote and no shared cache', async ({ name, text }) => {
    const backend = vi.fn().mockResolvedValue(Response.json(QUOTE));
    vi.stubGlobal('fetch', backend);

    const response = await worker.fetch(new Request(`https://www.supletivo.net.br/${name}`), { ASSETS: assets(text) });
    const body = await response.text();

    expect(backend).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('private, no-cache, must-revalidate');
    expect(response.headers.get('content-length')).toBeNull();
    expect(body).toBe(rewritePricedText(text, QUOTE, null));
    expect(body).toContain(formatBRL(159.9));
  });

  it.each(FILES)('the Worker serves $name with no amount when the pricing endpoint is down', async ({ name, text }) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('upstream error', { status: 503 })));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const response = await worker.fetch(new Request(`https://www.supletivo.net.br/${name}`), { ASSETS: assets(text) });
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).not.toContain('R$');
    expect(body).toContain('Condições temporariamente indisponíveis.');
  });
});
