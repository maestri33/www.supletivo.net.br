// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { faq } from '../../src/data/faq';
import { unavailablePaymentMicrocopy, unavailablePaymentSentence } from '../../src/data/price';
import { formatBRL } from '../../src/lib/commercial-pricing';
import { rewritePricing } from '../../src/lib/edge-pricing';

// HTMLRewriter only exists in workerd. This stand-in records the handlers so their logic can be called
// directly; the real rewrite of the built pages is exercised with wrangler dev.
type Handler = { element?: (element: FakeElement) => void };
let handlers: Array<[string, Handler]>;

class FakeElement {
  content: string | null = null;
  html: boolean | undefined;
  constructor(public attributes: Record<string, string>) {}
  getAttribute(name: string) {
    return name in this.attributes ? this.attributes[name] : null;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  setInnerContent(content: string, options?: { html: boolean }) {
    this.content = content;
    this.html = options?.html;
  }
}

const run = (selector: string, element: FakeElement) => {
  for (const [registered, handler] of handlers) if (registered === selector) handler.element?.(element);
  return element;
};

const quote = { pix: '999.00', card: { installments: 12, installment: '159.90', total: '1918.80' }, anchor_full: '1615.00' };

beforeEach(() => {
  handlers = [];
  vi.stubGlobal('HTMLRewriter', class {
    on(selector: string, handler: Handler) {
      handlers.push([selector, handler]);
      return this;
    }
    transform(response: Response) {
      return response;
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('price sentence without a quote', () => {
  it('replaces a marked block with its whole sentence', () => {
    rewritePricing(new Response(''), null, null);
    const block = run('[data-price-unavailable]', new FakeElement({ 'data-price-unavailable': 'Comece hoje.' }));
    expect(block.content).toBe('Comece hoje.');
    expect(block.attributes).not.toHaveProperty('hidden');
  });

  it('empties and hides a marked block with no sentence', () => {
    rewritePricing(new Response(''), null, null);
    const block = run('[data-price-unavailable]', new FakeElement({ 'data-price-unavailable': '' }));
    expect(block.content).toBe('');
    expect(block.attributes).toHaveProperty('hidden', '');
  });

  it('does not drop the placeholder into a hook that is itself a marked block', () => {
    rewritePricing(new Response(''), null, null);
    const item = run('[data-price-card-line]', new FakeElement({ 'data-price-card-line': '', 'data-price-unavailable': '' }));
    expect(item.content).toBeNull();
  });

  it('still fills a hook outside any marked block, such as the sticky bar', () => {
    rewritePricing(new Response(''), null, null);
    const sticky = run('[data-price-card-line-short], .sticky-price strong', new FakeElement({ 'data-price-card-line-short': '' }));
    expect(sticky.content).toBe('Condições temporariamente indisponíveis');
  });
});

describe('price sentence with a quote', () => {
  it('leaves marked blocks alone and fills their hooks', () => {
    rewritePricing(new Response(''), quote, null);
    expect(handlers.some(([selector]) => selector === '[data-price-unavailable]')).toBe(false);
    const item = run('[data-price-card-line]', new FakeElement({ 'data-price-card-line': '', 'data-price-unavailable': '' }));
    expect(item.content).toBe(`12x de ${formatBRL(159.9)}`);
  });

  it('writes the promoter name as text, not HTML', () => {
    const promoterName = '<img src=x onerror=alert(1)>Ana';
    rewritePricing(new Response(''), { ...quote, promoter_name: promoterName }, 'ana');
    const name = run('[data-promoter-name]', new FakeElement({ 'data-promoter-name': '' }));
    expect(name.content).toBe(promoterName);
    expect(name.html).toBe(false);
  });
});

describe('sentences shown without a quote', () => {
  it('quote no amount', () => {
    for (const text of [unavailablePaymentSentence, unavailablePaymentMicrocopy]) {
      expect(text).not.toMatch(/R\$|\d/);
    }
  });

  it('wrap the whole price sentence of the FAQ payment answer and keep the rest', () => {
    const payment = faq.find((item) => item.q === 'Quais são as formas de pagamento?')!;
    const match = payment.html!.match(/^<span data-price-unavailable="([^"]*)">(.*)<\/span> (.*)$/s);
    expect(match).not.toBeNull();
    expect(match![1]).toBe(unavailablePaymentSentence);
    expect(match![2]).toContain('data-price-card-line');
    expect(match![2]).toContain('data-price-pix-val');
    expect(match![3]).toBe('A escolha é feita na matrícula, dentro do app.');
  });
});
