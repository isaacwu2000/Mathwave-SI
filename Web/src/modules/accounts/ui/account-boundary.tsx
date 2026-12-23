'use client';
import Link from 'next/link';
import { UsageLimitDialog } from './usage-limit-dialog.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccountContext } from '../hooks/use-account.tsx';
import type { AccountStatus } from '../types/index.ts';
import { completeGoogleSignIn } from '../runtime/client.ts';

/** Initializes a private guest or signed-in account before mounting saved work. */
export function AccountBoundary({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [error, setError] = useState('');
  const identityGeneration = useRef(0);
  const refresh = (initialize = false) => {
    const generation = identityGeneration.current;
    const request = async () => {
      if (
        initialize &&
        new URLSearchParams(window.location.search).has(
          'neon_auth_session_verifier',
        )
      ) {
        await completeGoogleSignIn();
        return;
      }
      const response = await fetch('/api/account', {
        method: initialize ? 'POST' : 'GET',
        cache: 'no-store',
      });
      const body = (await response.json()) as AccountStatus & {
        error?: string;
      };
      return { response, body };
    };
    // Start the request immediately. Only a response for the current session can update the page.
    return request()
      .then((result) => {
        if (!result || generation !== identityGeneration.current) return;
        const { response, body } = result;
        if (!response.ok) {
          if (response.status === 401 || response.status === 403)
            setStatus(null);
          throw new Error(body.error ?? 'Your account could not be loaded.');
        }
        setStatus(body);
        setError('');
      })
      .catch((failure) => {
        if (generation === identityGeneration.current) throw failure;
      });
  };
  const refreshWithFeedback = (initialize = false) => {
    const generation = identityGeneration.current;
    void refresh(initialize).catch((failure) => {
      if (generation === identityGeneration.current) setError(failure.message);
    });
  };
  useEffect(() => {
    refreshWithFeedback(true);
    const timer = setInterval(() => {
      if (!document.hidden) refreshWithFeedback();
    }, 60000);
    const changed = (event: StorageEvent) => {
      if (event.key === 'mathwave-account-change') {
        identityGeneration.current += 1;
        setStatus(null);
        refreshWithFeedback(true);
      }
    };
    const visible = () => {
      if (!document.hidden) refreshWithFeedback();
    };
    window.addEventListener('storage', changed);
    document.addEventListener('visibilitychange', visible);
    return () => {
      identityGeneration.current += 1;
      clearInterval(timer);
      window.removeEventListener('storage', changed);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  if (!status)
    return (
      <main className="auth-page">
        <section className="auth-content">
          <Link className="auth-brand" href="/">
            Mathwave
          </Link>
          <h1>
            {error
              ? 'Let’s get you back to your work'
              : 'Opening your workspace…'}
          </h1>
          {error ? (
            <>
              <p role="alert">{error}</p>
              <Link className="soft-button" href="/auth">
                Sign in
              </Link>
              <button
                className="soft-button"
                onClick={() => refreshWithFeedback(true)}
              >
                Retry
              </button>
            </>
          ) : (
            <output>Checking your account and saved work.</output>
          )}
        </section>
      </main>
    );
  return (
    <AccountContext.Provider value={{ status, refresh }}>
      <div key={status.identity.owner}>{children}</div>
      <UsageLimitDialog status={status} refresh={refresh} />
    </AccountContext.Provider>
  );
}
