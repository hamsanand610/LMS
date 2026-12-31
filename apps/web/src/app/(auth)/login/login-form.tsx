'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import {
  createAccessRequestSchema,
  loginSchema,
  type AccessRequestRole,
  type MeResponse,
} from '@lms/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api/http';
import { isApiError } from '@/lib/api/errors';
import { portalHome } from '@/lib/auth/portals';
import { announceSessionChange } from '@/lib/auth/session-sync';

/** Form schema: the shared schema with an explicit boolean (no default) so input and output types match. */
const formSchema = loginSchema.extend({ rememberMe: z.boolean() });
type LoginFormValues = z.infer<typeof formSchema>;

export function LoginForm({ next }: { next: string | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [signupOpen, setSignupOpen] = useState(false);
  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupRole, setSignupRole] = useState<AccessRequestRole>('student');
  const [signupNote, setSignupNote] = useState('');
  const [signupError, setSignupError] = useState<string | null>(null);
  const [signupSuccess, setSignupSuccess] = useState(false);
  const [signupSubmitting, setSignupSubmitting] = useState(false);
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: '', password: '', rememberMe: false },
  });

  // A page load after the 15-minute access token expired lands here although the refresh cookie is
  // still valid (it is only sent to /api/v1/auth, so server components cannot see it). Restore the
  // session silently when a previous sign-in left its CSRF cookie behind.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.cookie.includes('lms_csrf=')) return;
    let cancelled = false;
    api<MeResponse>('/auth/refresh', { method: 'POST', noRefresh: true })
      .then(() => api<MeResponse>('/me', { noRefresh: true }))
      .then((me) => {
        if (cancelled) return;
        router.replace(next ?? portalHome(me.homePortal));
        router.refresh();
      })
      .catch(() => {
        // No valid session: stay on the form.
      });
    return () => {
      cancelled = true;
    };
  }, [next, router]);

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await api('/auth/login', { body: values, noRefresh: true });
      const me = await api<MeResponse>('/me');
      // Other open tabs now act as this person: they reload to show what this person may see.
      announceSessionChange({ type: 'signed-in', userId: me.user.id });
      router.replace(next ?? portalHome(me.homePortal));
      router.refresh();
    } catch (e) {
      if (isApiError(e)) {
        if (e.code === 'account_inactive')
          setError('This account is not active. Contact your administrator.');
        else if (e.status === 429)
          setError('Too many sign-in attempts. Wait 15 minutes, then try again.');
        else setError('The email or password is incorrect.');
      } else {
        setError('Could not reach the server. Check your connection and try again.');
      }
    }
  });

  const { errors, isSubmitting } = form.formState;
  const rememberMe = useWatch({ control: form.control, name: 'rememberMe' });

  async function enterDemo() {
    setError(null);
    setDemoLoading(true);
    try {
      await api('/auth/demo', { method: 'POST', noRefresh: true });
      const me = await api<MeResponse>('/me');
      announceSessionChange({ type: 'signed-in', userId: me.user.id });
      setDemoOpen(false);
      router.replace(portalHome(me.homePortal));
      router.refresh();
    } catch {
      setDemoOpen(false);
      setError('Could not start the demonstration session. Please try again.');
    } finally {
      setDemoLoading(false);
    }
  }

  async function submitSignup(event: React.FormEvent) {
    event.preventDefault();
    setSignupError(null);
    const parsed = createAccessRequestSchema.safeParse({
      name: signupName,
      email: signupEmail,
      requestedRole: signupRole,
      note: signupNote.trim() || undefined,
    });
    if (!parsed.success) {
      setSignupError(parsed.error.issues[0]?.message ?? 'Please check your details.');
      return;
    }
    setSignupSubmitting(true);
    try {
      await api('/access-requests', {
        method: 'POST',
        body: parsed.data,
        noRefresh: true,
      });
      setSignupSuccess(true);
    } catch (e) {
      if (isApiError(e)) {
        setSignupError(e.message || 'Could not submit your request. Please try again.');
      } else {
        setSignupError('Could not reach the server. Check your connection and try again.');
      }
    } finally {
      setSignupSubmitting(false);
    }
  }

  function resetSignup(open: boolean) {
    if (signupSubmitting) return;
    setSignupOpen(open);
    if (!open) {
      setSignupError(null);
      setSignupSuccess(false);
      setSignupName('');
      setSignupEmail('');
      setSignupRole('student');
      setSignupNote('');
    }
  }

  return (
    <>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            {...form.register('email')}
            aria-invalid={!!errors.email}
          />
          {errors.email ? <p className="text-sm text-danger">{errors.email.message}</p> : null}
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link
              href="/forgot-password"
              className="text-[13px] font-medium text-brand underline-offset-4 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            {...form.register('password')}
            aria-invalid={!!errors.password}
          />
          {errors.password ? (
            <p className="text-sm text-danger">{errors.password.message}</p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id="rememberMe"
            checked={rememberMe}
            onCheckedChange={(v) => form.setValue('rememberMe', v === true)}
          />
          <Label htmlFor="rememberMe" className="font-normal">
            Keep me signed in on this device
          </Label>
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting || demoLoading}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <div className="mt-5 space-y-3">
        <div className="relative flex items-center py-1">
          <div className="flex-1 border-t border-border" />
          <span className="px-3 text-xs uppercase tracking-wider text-muted-foreground">or</span>
          <div className="flex-1 border-t border-border" />
        </div>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          disabled={isSubmitting || demoLoading}
          onClick={() => setDemoOpen(true)}
        >
          Explore SI Academy Demo
        </Button>
        <p className="pt-1 text-center text-sm text-muted-foreground">
          New to SI Academy?{' '}
          <button
            type="button"
            onClick={() => resetSignup(true)}
            className="font-medium text-brand underline-offset-4 hover:underline"
          >
            Sign up
          </button>
        </p>
      </div>

      <Dialog open={signupOpen} onOpenChange={resetSignup}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request an account</DialogTitle>
            <DialogDescription>
              Submit your details below. A Super Admin will review your request and email you an
              invitation link to set your password.
            </DialogDescription>
          </DialogHeader>
          {signupSuccess ? (
            <div className="space-y-4">
              <Alert>
                <AlertDescription>
                  Request submitted! Once an administrator approves it, you will receive an email
                  with a link to set your password and sign in.
                </AlertDescription>
              </Alert>
              <DialogFooter>
                <Button type="button" onClick={() => resetSignup(false)}>
                  Back to sign in
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={submitSignup} className="space-y-4" noValidate>
              {signupError ? (
                <Alert variant="destructive">
                  <AlertDescription>{signupError}</AlertDescription>
                </Alert>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="signup-name">Full name</Label>
                <Input
                  id="signup-name"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  placeholder="Your full name"
                  autoComplete="name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="signup-email">Email</Label>
                <Input
                  id="signup-email"
                  type="email"
                  inputMode="email"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </div>
              <div className="space-y-2">
                <Label>I am joining as</Label>
                <div className="grid grid-cols-2 gap-2">
                  {(['student', 'trainer'] as const).map((role) => (
                    <Button
                      key={role}
                      type="button"
                      variant={signupRole === role ? 'default' : 'outline'}
                      onClick={() => setSignupRole(role)}
                      className="capitalize"
                    >
                      {role}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="signup-note">Note (optional)</Label>
                <Input
                  id="signup-note"
                  value={signupNote}
                  onChange={(e) => setSignupNote(e.target.value)}
                  placeholder="Batch or reason for joining"
                  maxLength={500}
                />
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={signupSubmitting}
                  onClick={() => resetSignup(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={signupSubmitting}>
                  {signupSubmitting ? 'Sending request…' : 'Send request'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={demoOpen} onOpenChange={(open) => !demoLoading && setDemoOpen(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Explore SI Academy Demo</DialogTitle>
            <DialogDescription>
              You are entering an isolated demonstration environment with Demo Super Admin access.
              All students, trainers, batches, courses, and placement records are simulated. Changes
              made in demo mode never affect real user accounts or production data.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={demoLoading}
              onClick={() => setDemoOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" disabled={demoLoading} onClick={enterDemo}>
              {demoLoading ? 'Starting Demo…' : 'Continue to Demo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
