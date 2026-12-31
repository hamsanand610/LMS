'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AccessRequestSummary } from '@lms/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { isApiError } from '@/lib/api/errors';
import { api } from '@/lib/api/http';

export function AccessRequestsPanel() {
  const [items, setItems] = useState<AccessRequestSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<AccessRequestSummary[]>('/access-requests?status=pending');
      setItems(data);
      setError(null);
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Could not load access requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api<AccessRequestSummary[]>('/access-requests?status=pending')
      .then((data) => {
        if (!active) return;
        setItems(data);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(isApiError(e) ? e.message : 'Could not load access requests.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function approve(req: AccessRequestSummary) {
    setBusyId(req.id);
    setError(null);
    setNotice(null);
    try {
      await api(`/access-requests/${req.id}/approve`, { method: 'POST', body: {} });
      setNotice(`Approved ${req.email}. An invitation email has been sent to set their password.`);
      await load();
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Could not approve request.');
    } finally {
      setBusyId(null);
    }
  }

  async function reject(req: AccessRequestSummary) {
    setBusyId(req.id);
    setError(null);
    setNotice(null);
    try {
      await api(`/access-requests/${req.id}/reject`, { method: 'POST', body: {} });
      setNotice(`Rejected access request from ${req.email}.`);
      await load();
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Could not reject request.');
    } finally {
      setBusyId(null);
    }
  }

  if (loading && items.length === 0) return null;
  if (!error && !notice && items.length === 0) return null;

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          Pending access requests
          <Badge variant="secondary">{items.length}</Badge>
        </CardTitle>
        <CardDescription>
          Requests submitted from the Sign in page. Approving sends a single-use invitation link by
          email so the user can set their password.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {notice ? (
          <Alert>
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        ) : null}
        {items.map((req) => (
          <div
            key={req.id}
            className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{req.name}</span>
                <Badge variant="outline" className="capitalize">
                  {req.requestedRole}
                </Badge>
              </div>
              <p className="truncate text-sm text-muted-foreground">{req.email}</p>
              {req.note ? <p className="text-sm text-muted-foreground">{req.note}</p> : null}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busyId === req.id}
                onClick={() => void approve(req)}
              >
                {busyId === req.id ? 'Working…' : 'Approve & invite'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyId === req.id}
                onClick={() => void reject(req)}
              >
                Reject
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
