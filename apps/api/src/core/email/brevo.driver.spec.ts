import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/env.js';
import { BrevoEmailDriver, parseSender } from './brevo.driver.js';

describe('BrevoEmailDriver', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses display-name and plain sender addresses', () => {
    expect(parseSender('SI Academy <hamsanand610@gmail.com>')).toEqual({
      name: 'SI Academy',
      email: 'hamsanand610@gmail.com',
    });
    expect(parseSender('noreply@example.com')).toEqual({ email: 'noreply@example.com' });
  });

  it('fails healthCheck cleanly when BREVO_API_KEY is empty', async () => {
    const driver = new BrevoEmailDriver({
      BREVO_API_KEY: '',
      EMAIL_FROM: 'noreply@example.com',
    } as AppConfig);
    expect(await driver.healthCheck()).toEqual({
      ok: false,
      detail: 'BREVO_API_KEY is not configured',
    });
  });

  it('sends transactional email over HTTPS', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ messageId: '<msg-1>' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const driver = new BrevoEmailDriver({
      BREVO_API_KEY: 'test-key',
      EMAIL_FROM: 'SI Academy <noreply@example.com>',
    } as AppConfig);

    const result = await driver.send({
      to: 'student@example.com',
      subject: 'Welcome',
      text: 'Hello',
      html: '<p>Hello</p>',
    });

    expect(result).toEqual({ id: '<msg-1>' });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
  });
});
