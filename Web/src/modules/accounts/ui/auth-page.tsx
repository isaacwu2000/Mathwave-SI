'use client';
import Link from 'next/link';
import { MathwaveBrand } from '../../../components/ui/mathwave-brand';
import { useEffect, useRef } from 'react';
import { useAuthForm, type AuthFormOptions } from '../hooks/use-auth-form.ts';

function GoogleIcon() {
  return (
    <svg
      aria-hidden="true"
      className="auth-google-icon"
      width="24"
      height="24"
      viewBox="0 0 24 24"
    >
      <path
        d="M21.805 10.023h-9.587v3.955h5.516c-.237 1.27-.955 2.347-2.034 3.07v2.55h3.292c1.926-1.774 3.038-4.386 3.038-7.48 0-.71-.064-1.394-.225-2.095z"
        fill="#4285F4"
      />
      <path
        d="M12.218 22c2.75 0 5.057-.91 6.743-2.466l-3.292-2.55c-.914.612-2.081.973-3.451.973-2.65 0-4.894-1.79-5.695-4.196H3.126v2.63C4.804 19.722 8.249 22 12.218 22z"
        fill="#34A853"
      />
      <path
        d="M6.523 13.762a5.993 5.993 0 0 1 0-3.827v-2.63H3.126a10.008 10.008 0 0 0 0 9.087l3.397-2.63z"
        fill="#FBBC05"
      />
      <path
        d="M12.218 5.978c1.495 0 2.838.514 3.895 1.523l2.925-2.925C17.275 2.932 14.968 2 12.218 2 8.249 2 4.804 4.278 3.126 7.305l3.397 2.63c.801-2.406 3.045-3.957 5.695-3.957z"
        fill="#EA4335"
      />
    </svg>
  );
}

/** One task per form, using the same real email/password flow locally and deployed. */
export function AuthPage(options: AuthFormOptions) {
  const {
    mode,
    email,
    password,
    passwordTooShort,
    otp,
    pending,
    message,
    error,
    configured,
    verificationSent,
    changeMode,
    updateEmail,
    setPassword,
    setPasswordTooShort,
    setOtp,
    submit,
    google,
    resendVerification,
  } = useAuthForm(options);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousMode = useRef(mode);
  useEffect(() => {
    if (previousMode.current !== mode) heading.current?.focus();
    previousMode.current = mode;
  }, [mode]);
  const social = mode === 'signin' || mode === 'signup';
  return (
    <main className="auth-page auth-signin-page">
      <div className="auth-brand">
        <MathwaveBrand />
      </div>
      <section
        className={`auth-content auth-entry-content${social ? '' : ' auth-entry-single'}`}
        aria-labelledby="auth-heading"
      >
        <h1 id="auth-heading" ref={heading} tabIndex={-1}>
          {
            {
              signin: 'Sign in',
              signup: 'Create an account',
              forgot: 'Reset your password',
              reset: 'Choose a new password',
              verify: 'Confirm your email',
            }[mode]
          }
        </h1>
        {mode !== 'signin' && mode !== 'signup' && (
          <p className="auth-intro">
            {mode === 'verify'
              ? verificationSent
                ? `Enter the code sent to ${email}. You only need to confirm ownership once.`
                : 'Enter your email and request a verification code. You only need to confirm ownership once.'
              : 'Enter your details to get back to your work.'}
          </p>
        )}
        {!configured && (
          <p role="alert">
            Sign-in is temporarily unavailable. Please try again shortly.
          </p>
        )}
        <div className={social ? 'auth-methods' : undefined}>
          {social && (
            <div className="auth-social">
              <button
                className="soft-button auth-google"
                disabled={pending || !configured}
                onClick={() => void google()}
              >
                <GoogleIcon />
                <span>Sign in with Google</span>
              </button>
            </div>
          )}
          <div className="auth-email">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              {mode !== 'reset' && (
                <label>
                  Email
                  <input
                    autoComplete="email"
                    type="email"
                    required
                    value={email}
                    onChange={(event) => updateEmail(event.currentTarget.value)}
                    disabled={pending}
                  />
                </label>
              )}
              {['signin', 'signup', 'reset'].includes(mode) && (
                <label>
                  Password
                  <input
                    autoComplete={
                      mode === 'signin' ? 'current-password' : 'new-password'
                    }
                    type="password"
                    required
                    minLength={mode === 'signin' ? undefined : 12}
                    maxLength={128}
                    value={password}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setPassword(value);
                      if (
                        !value ||
                        value.length >= event.currentTarget.minLength
                      )
                        setPasswordTooShort(false);
                    }}
                    onInvalid={(event) => {
                      if (!event.currentTarget.validity.tooShort) return;
                      event.preventDefault();
                      event.currentTarget.focus();
                      setPasswordTooShort(true);
                    }}
                    aria-invalid={passwordTooShort || undefined}
                    aria-describedby={
                      passwordTooShort ? 'password-guidance' : undefined
                    }
                    disabled={pending}
                  />
                  {passwordTooShort && (
                    <span
                      id="password-guidance"
                      className="auth-guidance"
                      role="alert"
                    >
                      Use at least 12 characters. A few memorable words work
                      well.
                    </span>
                  )}
                </label>
              )}
              {mode === 'verify' && (
                <label>
                  Verification code
                  <input
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    disabled={pending}
                  />
                </label>
              )}
              {error && (
                <p className="auth-error" role="alert">
                  {error}
                </p>
              )}
              {message && <output>{message}</output>}
              <button
                className="soft-button auth-submit"
                disabled={pending || !configured}
              >
                {pending
                  ? 'Please wait…'
                  : {
                      signin: 'Sign in with email',
                      signup: 'Create account',
                      forgot: 'Send reset link',
                      reset: 'Save new password',
                      verify: 'Confirm email',
                    }[mode]}
              </button>
            </form>
            <div className="auth-links">
              {mode === 'signin' ? (
                <>
                  <button onClick={() => changeMode('signup')}>
                    Create an account
                  </button>
                  <button onClick={() => changeMode('forgot')}>
                    Forgot password?
                  </button>
                </>
              ) : (
                <button onClick={() => changeMode('signin')}>
                  Back to sign in
                </button>
              )}
              {mode === 'verify' && (
                <button
                  disabled={pending || !email}
                  onClick={() => void resendVerification()}
                >
                  {verificationSent
                    ? 'Send a new code'
                    : 'Send verification code'}
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
      <nav className="information-links auth-footer" aria-label="Information">
        <Link href="/privacy">Privacy</Link>
      </nav>
    </main>
  );
}
