'use client';

import { useEffect, useState } from 'react';
import {
  accountChanged,
  getAuthClient,
  signInWithEmail,
} from '../runtime/client.ts';

type Mode = 'signin' | 'signup' | 'forgot' | 'reset' | 'verify';

export type AuthFormOptions = {
  initialMode?: Mode;
  resetToken?: string;
  oauthError?: boolean;
};

/** Owns authentication requests and form transitions independently of the account page layout. */
export function useAuthForm({
  initialMode = 'signin',
  resetToken = '',
  oauthError = false,
}: AuthFormOptions) {
  const [mode, setMode] = useState<Mode>(resetToken ? 'reset' : initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordTooShort, setPasswordTooShort] = useState(false);
  const [otp, setOtp] = useState('');
  const [token] = useState(resetToken);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(
    oauthError ? 'Sign-in could not finish. Try again or use email.' : '',
  );
  const [configured, setConfigured] = useState(true);
  const [verificationSent, setVerificationSent] = useState(false);
  useEffect(() => {
    void fetch('/api/account/config')
      .then((r) => r.json())
      .then((v: unknown) =>
        setConfigured(Boolean((v as { configured?: boolean }).configured)),
      )
      .catch(() => setConfigured(false));
  }, []);
  const changeMode = (next: Mode) => {
    setMode(next);
    setError('');
    setMessage('');
    setPassword('');
    setPasswordTooShort(false);
    setVerificationSent(false);
  };
  const updateEmail = (value: string) => {
    setEmail(value);
    setVerificationSent(false);
  };
  const sendVerificationCode = async () =>
    (await getAuthClient()).emailOtp.sendVerificationOtp({
      email,
      type: 'email-verification',
    });
  // Enter verification before sending, so delivery failures can be retried here.
  const beginVerification = async () => {
    setMode('verify');
    setVerificationSent(false);
    const result = await sendVerificationCode();
    if (result.error)
      throw new Error(
        'Could not send a code. Use Send verification code to retry.',
      );
    setVerificationSent(true);
    setMessage('Check your inbox for a verification code.');
  };
  const submit = async () => {
    setPending(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'signin') {
        const result = await signInWithEmail(email, password);
        if (result === 'verify-email') await beginVerification();
        else accountChanged();
      } else if (mode === 'signup') {
        const result = await (
          await getAuthClient()
        ).signUp.email({
          email,
          password,
          name: 'Student',
        });
        if (result.error)
          throw new Error(result.error.message ?? 'Account creation failed.');
        await beginVerification();
      } else if (mode === 'verify') {
        const result = await (
          await getAuthClient()
        ).emailOtp.verifyEmail({ email, otp });
        if (result.error)
          throw new Error(
            result.error.message ??
              'That code did not work. Request a new one.',
          );
        if (password) {
          const signedIn = await (
            await getAuthClient()
          ).signIn.email({ email, password });
          if (signedIn.error)
            throw new Error(
              signedIn.error.message ?? 'Email confirmed. Sign in to continue.',
            );
          accountChanged();
        } else {
          setMode('signin');
          setMessage('Email confirmed. Sign in to continue.');
        }
      } else if (mode === 'forgot') {
        const result = await (
          await getAuthClient()
        ).requestPasswordReset({
          email,
          redirectTo: new URL('/auth', window.location.origin).href,
        });
        if (result.error)
          throw new Error(
            'Recovery email could not be sent. Try again in a moment.',
          );
        setMessage(
          'If an account exists for this email, you’ll receive a password-reset link.',
        );
      } else {
        const result = await (
          await getAuthClient()
        ).resetPassword({
          token,
          newPassword: password,
        });
        if (result.error)
          throw new Error(
            result.error.message ??
              'This reset link may have expired. Request another.',
          );
        setMode('signin');
        setMessage('Password reset. Sign in with your new password.');
        setPassword('');
      }
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Sign-in is unavailable. Try again.',
      );
    } finally {
      setPending(false);
    }
  };
  const google = async () => {
    setPending(true);
    setError('');
    try {
      const result = await (
        await getAuthClient()
      ).signIn.social({
        provider: 'google',
        callbackURL: new URL('/auth/callback', window.location.origin).href,
        errorCallbackURL: new URL('/auth?error=google', window.location.origin)
          .href,
      });
      if (result.error)
        throw new Error(
          result.error.message ?? 'Google sign-in is unavailable.',
        );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Google sign-in is unavailable.',
      );
      setPending(false);
    }
  };
  const resendVerification = async () => {
    setPending(true);
    setError('');
    setMessage('');
    try {
      const result = await sendVerificationCode();
      setVerificationSent(!result.error);
      setMessage(
        result.error
          ? 'Could not send a code. Try again.'
          : 'A new code is on its way.',
      );
    } catch {
      setError('Could not send a code. Try again.');
    } finally {
      setPending(false);
    }
  };
  return {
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
  };
}
