import { Loader2, LockKeyhole } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Wordmark } from '@/components/wordmark';
import { errorMessage } from '@/lib/api';
import { useLogin, useSession } from './use-session';

/** Only same-app admin paths are accepted as redirect targets. */
export function safeNext(next: string | null): string {
  if (!next?.startsWith('/admin') || next.startsWith('//')) return '/admin';
  return next;
}

export function LoginPage() {
  const [params] = useSearchParams();
  const session = useSession();
  const login = useLogin();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const userRef = useRef<HTMLInputElement>(null);
  const next = safeNext(params.get('next'));

  useEffect(() => {
    document.title = 'Sign in — Project Monitor';
    userRef.current?.focus();
  }, []);

  if (session.data?.authenticated) return <Navigate to={next} replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ username, password }, { onError: () => setPassword('') });
  };

  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-[360px]">
        <div className="mb-8">
          <Wordmark sub="Project Monitor · Admin" />
        </div>
        <form
          onSubmit={submit}
          className="grid gap-4 rounded-xl border border-border bg-surface p-6"
          noValidate
        >
          <div className="flex items-center gap-2">
            <LockKeyhole className="size-4 text-muted" aria-hidden />
            <h1 className="font-semibold text-[17px]">Sign in</h1>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="username">Username</Label>
            <Input
              ref={userRef}
              id="username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <div aria-live="polite" className="min-h-5 text-danger text-sm">
            {login.isError ? errorMessage(login.error) : null}
          </div>
          <Button type="submit" disabled={login.isPending || !username || !password}>
            {login.isPending ? <Loader2 className="animate-spin" /> : null}
            Sign in
          </Button>
        </form>
        <p className="mt-6 text-center text-subtle text-xs">
          Forgot your password? Reset it on the server with{' '}
          <code className="font-mono">cli admin:reset-password</code>.
        </p>
      </div>
    </div>
  );
}
