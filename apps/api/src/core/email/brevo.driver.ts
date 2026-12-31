import type { AppConfig } from '../config/env.js';
import type { EmailDriver, EmailMessage } from './email.driver.js';

const BREVO_API_BASE = 'https://api.brevo.com/v3';

export function parseSender(from: string): { email: string; name?: string } {
  const trimmed = from.trim();
  const match = trimmed.match(/^(.+?)\s*<([^<>]+)>$/);
  if (match) {
    const name = match[1]?.trim().replace(/^["']|["']$/g, '');
    const email = match[2]?.trim() ?? '';
    return name ? { name, email } : { email };
  }
  return { email: trimmed };
}

/**
 * Brevo transactional email over HTTPS (port 443). Works on free PaaS hosts such as Render Free
 * where outbound SMTP ports (25/465/587) are blocked. Zero extra dependencies.
 */
export class BrevoEmailDriver implements EmailDriver {
  readonly name = 'brevo';

  constructor(private readonly config: AppConfig) {}

  async send(message: EmailMessage): Promise<{ id: string | null }> {
    const sender = parseSender(this.config.EMAIL_FROM);
    const res = await fetch(`${BREVO_API_BASE}/smtp/email`, {
      method: 'POST',
      headers: {
        'api-key': this.config.BREVO_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: message.to }],
        subject: message.subject,
        textContent: message.text,
        htmlContent: message.html,
        ...(message.replyTo ? { replyTo: parseSender(message.replyTo) } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Brevo API error (${res.status}): ${detail.slice(0, 200)}`);
    }

    const data = (await res.json().catch(() => ({}))) as { messageId?: string };
    return { id: typeof data.messageId === 'string' ? data.messageId : null };
  }

  async healthCheck(): Promise<{ ok: boolean; detail?: string }> {
    if (!this.config.BREVO_API_KEY) {
      return { ok: false, detail: 'BREVO_API_KEY is not configured' };
    }
    try {
      const res = await fetch(`${BREVO_API_BASE}/account`, {
        headers: {
          'api-key': this.config.BREVO_API_KEY,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return { ok: false, detail: `Brevo API returned HTTP ${res.status}` };
      return { ok: true };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }
}
