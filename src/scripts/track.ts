/**
 * Camada de eventos: dataLayer + track().
 * Nenhum pixel/tag instalado — GTM/GA4/Meta Pixel leem deste dataLayer
 * quando forem adicionados (ver comentário no <head> de Base.astro).
 */

declare global {
  interface Window {
    dataLayer: Record<string, unknown>[];
  }
}

window.dataLayer = window.dataLayer || [];

// Exact property names track() refuses: it throws in dev and drops them in production.
// Personal data under other keys, or inside values, is not caught.
const PERSONAL_KEYS = ['phone', 'cpf', 'email', 'name', 'tel'];

export function track(eventName: string, payload: Record<string, unknown> = {}): void {
  const safe = { ...payload };
  for (const key of PERSONAL_KEYS) {
    if (!(key in safe)) continue;
    if (import.meta.env.DEV) {
      throw new Error(`track("${eventName}"): "${key}" is on the personal data list and cannot go to the dataLayer`);
    }
    delete safe[key];
  }
  window.dataLayer.push({ event: eventName, ...safe });
}
