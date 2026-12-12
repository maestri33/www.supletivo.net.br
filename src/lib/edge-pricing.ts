import { parseCommercialPrice, formatBRL, type CommercialPrice } from './commercial-pricing';

interface RewriteElement {
  getAttribute(name: string): string | null;
  setInnerContent(content: string, options?: { html: boolean }): void;
  setAttribute(name: string, value: string): void;
  append(content: string, options?: { html: boolean }): void;
}
interface RewriteText { text: string; lastInTextNode: boolean; remove(): void; after(content: string): void }
declare const HTMLRewriter: { new(): {
  on(selector: string, handler: { element?: (el: RewriteElement) => void; text?: (text: RewriteText) => void }): any;
  transform(response: Response): Response;
} };

export function referralFromRequest(request: Request): string | null {
  const url = new URL(request.url);
  if (url.searchParams.has('ref')) return url.searchParams.get('ref');
  return null;
}

export async function fetchBackendPricing(ref: string | null): Promise<Record<string, unknown>> {
  const url = new URL('https://api.supletivo.net.br/v1/catalog/pricing');
  if (ref) url.searchParams.set('ref', ref);
  const response = await fetch(url, { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error('Pricing unavailable');
  const payload = await response.json() as Record<string, unknown>;
  parseCommercialPrice(payload, Boolean(ref));
  return payload;
}

// A pt-BR amount such as "R$ 1.615,00". It stops at the last digit, so a period that ends the sentence stays.
const AMOUNT = String.raw`R\$\s*\d+(?:\.\d{3})*(?:,\d+)?`;

function rewritePriceText(text: string, price: CommercialPrice): string {
  return text
    .replace(new RegExp(String.raw`\d{1,2}x\s+(?:de\s+)?${AMOUNT}`, 'g'), `${price.installments}x de ${formatBRL(price.perMonth)}`)
    // A savings amount ("economiza R$ 616 no Pix") is not the Pix total, so it is left alone.
    .replace(new RegExp(String.raw`(?<!(?:economiza|economia de)\s+)${AMOUNT}(?=\s*(?:no Pix|via Pix|à vista))`, 'gi'), formatBRL(price.pixTotal));
}

const quotesPrice = (value: unknown): boolean => typeof value === 'string' && /R\$\s*\d/.test(value);

/** Text that replaces a description quoting a price when there is no quote, so the description is never empty. */
export const NO_QUOTE_DESCRIPTION = 'Conheça o Supletivo Brasil e consulte as condições comerciais assim que estiverem disponíveis.';

export function updateStructuredPrices(node: any, price: CommercialPrice | null): any {
  if (typeof node === 'string') return price ? rewritePriceText(node, price) : node;
  if (Array.isArray(node)) {
    return node
      .filter(item => price || !quotesPrice(item?.acceptedAnswer?.text))
      .map(item => updateStructuredPrices(item, price));
  }
  if (!node || typeof node !== 'object') return node;
  const output = { ...node };
  for (const [key, value] of Object.entries(output)) {
    // A description that quotes a price is replaced instead of dropped, so the node keeps a description.
    if (!price && key === 'description' && quotesPrice(value)) output[key] = NO_QUOTE_DESCRIPTION;
    else if (!price && (key === 'offers' || quotesPrice(value))) delete output[key];
    else output[key] = updateStructuredPrices(value, price);
  }
  if (price && output['@type'] === 'AggregateOffer') {
    output.lowPrice = String(price.pixTotal);
    output.highPrice = String(price.cardTotal);
  }
  if (price && output['@type'] === 'Offer' && 'price' in output) {
    output.price = String(/cart|card|\d+x/i.test(String(output.name || output.category || '')) ? price.cardTotal : price.pixTotal);
  }
  return output;
}

const UNAVAILABLE = 'Condições temporariamente indisponíveis';

function rewritePricedLine(line: string, price: CommercialPrice): string {
  return rewritePriceText(line, price)
    .replace(new RegExp(String.raw`\d{1,2} parcelas de ${AMOUNT}`, 'g'), `${price.installments} parcelas de ${formatBRL(price.perMonth)}`)
    .replace(new RegExp(String.raw`(total(?::| de)\s*)${AMOUNT}`, 'g'), `$1${formatBRL(price.cardTotal)}`)
    .replace(new RegExp(String.raw`(economia de\s*)${AMOUNT}`, 'g'), `$1${formatBRL(Math.max(0, price.full - price.pixTotal))}`)
    .replace(new RegExp(String.raw`(âncora de\s*)${AMOUNT}`, 'g'), `$1${formatBRL(price.full)}`);
}

/**
 * Plain-text version of the price rewrite, for the static files that describe the offer to AI assistants.
 * The file text holds the build-time default, so every amount is taken from the live quote. With no quote, a
 * line that quotes an amount keeps only its list label and says the conditions are unavailable, so the file
 * carries no monetary amount, as the structured data in HTML does.
 */
export function rewritePricedText(text: string, payload: Record<string, unknown> | null, ref: string | null): string {
  const price = payload ? parseCommercialPrice(payload, Boolean(ref)) : null;
  return text.split('\n').map(line => {
    if (!/R\$\s*\d/.test(line)) return line;
    if (price) return rewritePricedLine(line, price);
    const label = line.match(/^\s*-\s+(?:\*\*[^*$]+\*\*|[^:*$]+):\s*/)?.[0] ?? '';
    return `${label}${UNAVAILABLE}.${line.endsWith('\r') ? '\r' : ''}`;
  }).join('\n');
}

/** Rewrite every monetary display from the same live backend quote, including no-JS HTML. */
export function rewritePricing(response: Response, payload: Record<string, unknown> | null, ref: string | null): Response {
  if (typeof HTMLRewriter === 'undefined') return response;
  const price = payload ? parseCommercialPrice(payload, Boolean(ref)) : null;
  const unavailable = 'Condições temporariamente indisponíveis';
  const month = price ? formatBRL(price.perMonth) : unavailable;
  const card = price ? `${price.installments}x de ${month}` : unavailable;
  const rewriter = new HTMLRewriter();
  rewriter.on('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]', { element(element) {
    const description = element.getAttribute('content') || '';
    if (!/R\$|\d+x\b/.test(description)) return;
    element.setAttribute('content', price
      ? rewritePriceText(description, price)
      : NO_QUOTE_DESCRIPTION);
  } });
  const savings = price && price.full - price.pixTotal > 0
    ? price.full - price.pixTotal
    : (price ? Math.max(0, Math.round((price.cardTotal - price.pixTotal) * 100) / 100) : 0);

  rewriter.on('[data-promo-scarcity], [data-card-aleta], [data-card-stamp], [data-promo-badge], [data-floating-promo]', { element(element) {
    const classes = (element.getAttribute('class') || '').split(/\s+/).filter(Boolean);
    if (!classes.includes('hidden')) classes.push('hidden');
    element.setAttribute('class', classes.join(' '));
  } });
  // With no quote, a block marked data-price-unavailable is swapped whole (see below), so its hooks are left alone.
  const replace = (selector: string, text: string, html = true) => rewriter.on(selector, { element(element) {
    if (!price && element.getAttribute('data-price-unavailable') !== null) return;
    element.setInnerContent(text, { html });
  } });
  replace('[data-price-card-line]', card);
  replace('[data-price-card-line-short], .sticky-price strong', price ? `${price.installments}x ${month}` : unavailable);
  replace('[data-price-pix-val]', price ? formatBRL(price.pixTotal) : unavailable);
  replace('[data-price-per-month], [data-price-digits]', month);
  replace('[data-price-sr]', price ? `${month} por mês` : unavailable);
  replace('[data-price-old-val]', price ? formatBRL(price.full) : unavailable);
  replace('[data-price-card-total]', price ? formatBRL(price.cardTotal) : unavailable);
  replace('[data-price-mode-line]', price ? `em ${price.installments}x de ${month} sem juros no cartão (total ${formatBRL(price.cardTotal)})` : 'Tente novamente em instantes.');
  replace('[data-price-save-line]', price && savings > 0 ? `— você economiza <span data-price-savings>${formatBRL(savings)}</span> no Pix` : '');
  replace('[data-price-savings]', savings > 0 ? formatBRL(savings) : '');
  if (price?.promoterName) {
    // The name comes from the backend, so it is written as text, never parsed as HTML.
    replace('[data-promoter-name]', price.promoterName, false);
  }
  replace('#pricing-title', 'Invista no seu futuro com segurança.');
  // A price hook sits inside a sentence, so the placeholder alone breaks it. A block that holds a price sentence
  // carries the whole sentence to show with no quote, or an empty value to be hidden.
  if (!price) rewriter.on('[data-price-unavailable]', { element(element) {
    const sentence = element.getAttribute('data-price-unavailable');
    element.setInnerContent(sentence || '');
    if (!sentence) element.setAttribute('hidden', '');
  } });
  rewriter.on('body', { element(element) {
    element.setAttribute('data-pricing-state', price ? 'available' : 'unavailable');
    if (payload) element.append(`<script id="sb-pricing" type="application/json">${JSON.stringify(payload).replace(/</g, '\\u003c')}</script>`, { html: true });
  } });
  let json = '';
  rewriter.on('script[type="application/ld+json"]', { text(chunk) {
    json += chunk.text;
    chunk.remove();
    if (chunk.lastInTextNode) {
      try { chunk.after(JSON.stringify(updateStructuredPrices(JSON.parse(json), price)).replace(/</g, '\\u003c')); } catch { /* Drop malformed structured data. */ }
      json = '';
    }
  } });
  return rewriter.transform(response);
}
