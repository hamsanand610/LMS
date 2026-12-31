import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../../core/config/env.js';
import { Judge0Driver } from './judge0.driver.js';

function headersFor(url: string, token: string): Record<string, string> {
  const driver = new Judge0Driver({
    JUDGE0_URL: url,
    JUDGE0_TOKEN: token,
  } as AppConfig);
  return (driver as unknown as { headers: () => Record<string, string> }).headers();
}

describe('Judge0Driver', () => {
  it('sends RapidAPI headers when JUDGE0_URL targets rapidapi.com', () => {
    expect(headersFor('https://judge0-ce.p.rapidapi.com', 'test-rapidapi-key')).toEqual({
      'X-RapidAPI-Key': 'test-rapidapi-key',
      'X-RapidAPI-Host': 'judge0-ce.p.rapidapi.com',
    });
  });

  it('sends X-Auth-Token for self-hosted Judge0 URLs', () => {
    expect(headersFor('https://judge0.internal', 'self-hosted-token')).toEqual({
      'X-Auth-Token': 'self-hosted-token',
    });
  });

  it('sends no auth headers when JUDGE0_TOKEN is empty', () => {
    expect(headersFor('https://ce.judge0.com', '')).toEqual({});
  });
});
