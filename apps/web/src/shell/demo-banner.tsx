'use client';

import { LogOut, RotateCcw, ShieldAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api/http';
import { announceSessionChange } from '@/lib/auth/session-sync';

/**
 * Persistent banner shown across all portals when signed in as the isolated Demo Super Admin.
 */
export function DemoBanner() {
  const router = useRouter();
  const [busy, setBusy] = useState<'reset' | 'exit' | null>(null);

  async function handleReset() {
    setBusy('reset');
    try {
      await api('/auth/demo/reset', { method: 'POST' });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleExit() {
    setBusy('exit');
    try {
      await api('/auth/logout', { method: 'POST', noRefresh: true }).catch(() => undefined);
      announceSessionChange({ type: 'signed-out' });
      router.replace('/login');
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      role="region"
      aria-label="Demonstration mode notice"
      className="border-b border-brand/20 bg-brand-soft/60 px-3 py-2 text-xs text-foreground sm:px-6 lg:px-8"
    >
      <div className="mx-auto flex w-full max-w-(--content-max) flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-brand px-2 py-0.5 text-[11px] font-semibold tracking-wide text-primary-foreground">
            <ShieldAlert className="size-3" aria-hidden="true" />
            DEMO MODE
          </span>
          <p className="text-foreground-secondary">
            Simulated Super Admin environment — all records are synthetic and isolated from
            production data.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            disabled={busy !== null}
            className="h-7 px-2.5 text-xs"
          >
            <RotateCcw className="mr-1.5 size-3" aria-hidden="true" />
            {busy === 'reset' ? 'Resetting…' : 'Reset Demo Data'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleExit}
            disabled={busy !== null}
            className="h-7 px-2.5 text-xs"
          >
            <LogOut className="mr-1.5 size-3" aria-hidden="true" />
            {busy === 'exit' ? 'Exiting…' : 'Exit Demo'}
          </Button>
        </div>
      </div>
    </div>
  );
}
