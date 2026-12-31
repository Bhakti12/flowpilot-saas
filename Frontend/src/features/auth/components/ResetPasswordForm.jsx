import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Lock } from 'lucide-react';
import * as authService from '../../../services/auth.service';
import { getPasswordChecklist, validatePasswordStrength } from '../utils/passwordValidation';
import AuthLayout from './AuthLayout';

export default function ResetPasswordForm() {
  const [searchParams] = useSearchParams();
  const initialToken = searchParams.get('token') || '';

  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const passwordChecks = getPasswordChecklist(newPassword);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSuccessMessage('');

    if (!token.trim()) {
      setError('Reset token is required.');
      return;
    }

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      setError(strengthError);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await authService.resetPassword({
        token: token.trim(),
        newPassword,
      });
      setSuccessMessage(response.message || 'Password reset successfully.');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      const detail = err.errors?.[0]?.message;
      setError(detail || err.message || 'Unable to reset password.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Set a new password"
      subtitle="Use your single-use reset token to choose a fresh password."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div className="rounded-xl border border-pink-200 bg-pink-50/80 px-4 py-3 text-sm text-pink-700">
            {error}
          </div>
        ) : null}

        {successMessage ? (
          <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3 text-sm text-blue-800">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <p>{successMessage}</p>
            </div>
            <Link
              to="/login"
              className="inline-flex w-full items-center justify-center rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Continue to sign in
            </Link>
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="reset-token" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Reset token
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="reset-token"
                  type="text"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste single-use reset token"
                  className="w-full rounded-xl border border-blue-100 bg-white/90 py-2.5 pr-3.5 pl-10 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reset-password" className="mb-1.5 block text-xs font-semibold text-slate-700">
                New password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="reset-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="e.g. Bhakti@1234"
                  className="w-full rounded-xl border border-blue-100 bg-white/90 py-2.5 pr-10 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {passwordChecks.map((rule) => (
                  <span
                    key={rule.label}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      rule.met
                        ? 'bg-blue-500/10 text-blue-700'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {rule.met ? <Check className="h-3 w-3" /> : null}
                    <span>{rule.label}</span>
                  </span>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="reset-confirm" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Confirm new password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="reset-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                  className="w-full rounded-xl border border-blue-100 bg-white/90 py-2.5 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-500/20 transition-all hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{isSubmitting ? 'Updating password...' : 'Reset password'}</span>
            </button>
          </>
        )}

        <p className="pt-2 text-center text-sm text-slate-600">
          Remembered your password?{' '}
          <Link to="/login" className="font-semibold text-blue-600 hover:text-purple-600">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
