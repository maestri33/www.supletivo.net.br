import { test as base, expect } from '@playwright/test';

export { expect };
export type { Page, Route } from '@playwright/test';

export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const previewOrigin = new URL(baseURL!).origin;
    const blocked: string[] = [];
    await context.route((url) => url.origin !== previewOrigin, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      blocked.push(`${request.method()} ${url.origin}${url.pathname}`);
      await route.abort('blockedbyclient');
    });
    await use(context);
    expect(blocked, 'Unexpected external browser requests').toEqual([]);
  },
});
