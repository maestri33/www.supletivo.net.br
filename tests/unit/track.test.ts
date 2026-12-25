import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { track } from '../../src/scripts/track';

const PERSONAL_KEYS = ['phone', 'cpf', 'email', 'name', 'tel'];

beforeEach(() => {
  window.dataLayer.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('track: personal data guard', () => {
  it.each(PERSONAL_KEYS)('development: throws on "%s" and pushes nothing', (key) => {
    vi.stubEnv('DEV', true);

    expect(() => track('lead_phone_existing', { existing: true, [key]: '11999990003' })).toThrow(`"${key}" is on the personal data list`);
    expect(window.dataLayer).toEqual([]);
  });

  it('development: the error does not repeat the value', () => {
    vi.stubEnv('DEV', true);

    expect(() => track('lead_phone_existing', { phone: '11999990003' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('11999990003') }),
    );
  });

  it.each(PERSONAL_KEYS)('production: drops "%s" and keeps the rest of the event', (key) => {
    vi.stubEnv('DEV', false);

    track('lead_phone_existing', { existing: true, [key]: '11999990003' });

    expect(window.dataLayer).toEqual([{ event: 'lead_phone_existing', existing: true }]);
  });

  it('production: drops every personal property of one event', () => {
    vi.stubEnv('DEV', false);

    track('lead_capture_submitted', {
      phone: '11999990003',
      cpf: '52998224725',
      email: 'aluno.teste@example.com',
      name: 'Aluno Teste',
      tel: '11999990003',
      has_cpf: true,
    });

    expect(window.dataLayer).toEqual([{ event: 'lead_capture_submitted', has_cpf: true }]);
  });

  it.each([true, false])('pushes an event with no personal property unchanged (DEV=%s)', (dev) => {
    vi.stubEnv('DEV', dev);
    const payload = { position: 'hero', value: 99, currency: 'BRL', has_email: true };

    track('cta_click', payload);

    expect(window.dataLayer).toEqual([{ event: 'cta_click', ...payload }]);
    expect(payload).toEqual({ position: 'hero', value: 99, currency: 'BRL', has_email: true });
  });

  it('pushes the event name alone when there is no payload', () => {
    track('page_view');

    expect(window.dataLayer).toEqual([{ event: 'page_view' }]);
  });
});
