import React, { useState } from 'react';
import { Building2, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { ApiError, portalApi, setInMemoryToken } from '../lib/api.ts';
import type { EmployeeRecord, SystemStatus } from '../types/portal.ts';

export function LoginView({
  systemStatus,
  onAuthenticated,
}: {
  systemStatus: SystemStatus;
  onAuthenticated: (user: EmployeeRecord) => void;
}) {
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login');
  const [showPassword, setShowPassword] = useState(false);

  // Login fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // First-run admin setup fields
  const [adminEmployeeId, setAdminEmployeeId] = useState('ADMIN01');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  // Recovery fields
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [recoveryNote, setRecoveryNote] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await portalApi.login(email.trim(), password);
      setInMemoryToken(res.accessToken);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await portalApi.bootstrapAdmin({
        employeeId: adminEmployeeId.trim(),
        employeeName: adminName.trim(),
        email: adminEmail.trim(),
        password: adminPassword,
      });
      setInMemoryToken(res.accessToken);
      onAuthenticated(res.user);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to initialize administrator account.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRecoveryNote(null);
    setSubmitting(true);
    try {
      const res = await portalApi.forgotPassword(recoveryEmail.trim());
      if (res.previewResetToken) {
        setResetToken(res.previewResetToken);
        setRecoveryNote(
          'Preview mode reset token generated below. Enter a new password to complete recovery.'
        );
        setMode('reset');
      } else {
        setRecoveryNote(res.message);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to process recovery request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await portalApi.resetPassword(resetToken.trim(), newPassword);
      setMode('login');
      setRecoveryNote('Password updated successfully. Sign in with your new password.');
      setNewPassword('');
      setResetToken('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <div className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          {/* Left corporate identity column */}
          <div className="lg:col-span-5 bg-slate-900 text-white p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className="text-xs font-medium tracking-wider text-slate-300 uppercase">
                    Internal Operations
                  </p>
                  <h1 className="text-base font-bold leading-tight tracking-tight">
                    WORK LINK INTERNATIONAL PVT. LTD.
                  </h1>
                </div>
              </div>

              <div className="mt-10">
                <h2 className="text-2xl font-semibold tracking-tight text-white">
                  Employee Collection &amp; Document Management Portal
                </h2>
                <p className="mt-3 text-sm text-slate-300 leading-relaxed">
                  Centralized employee-wise client collection registry, verified payment reference
                  ledger, and private identity document compliance.
                </p>
              </div>
            </div>

            <div className="mt-10 pt-6 border-t border-slate-800 space-y-3 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
                <span>Role-isolated access · No public registration</span>
              </div>
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-blue-400 shrink-0" />
                <span>
                  Internal Node.js SQLite Database · Max upload {systemStatus.maxUploadMb} MB
                </span>
              </div>
            </div>
          </div>

          {/* Right auth column */}
          <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-center">
            {!systemStatus.hasAdmin ? (
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  First-Run Administrator Setup
                </h2>
                <p className="mt-1.5 text-sm text-slate-500">
                  No administrator account exists yet. Provision the primary administrator account
                  to activate the portal and manage employees.
                </p>

                {error && (
                  <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                    {error}
                  </div>
                )}

                <form onSubmit={handleBootstrapAdmin} className="mt-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Admin Employee ID
                      </label>
                      <input
                        type="text"
                        required
                        value={adminEmployeeId}
                        onChange={(e) => setAdminEmployeeId(e.target.value)}
                        placeholder="ADMIN01"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 font-mono focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Administrator Name
                      </label>
                      <input
                        type="text"
                        required
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        placeholder="Full Name"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Administrator Login Email
                    </label>
                    <input
                      type="email"
                      required
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="admin@worklink.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Strong Password (min. 8 chars, letters + numbers)
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="Create a strong password"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-10 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400 transition-colors"
                  >
                    {submitting ? 'Creating Administrator...' : 'Create Administrator & Enter Portal'}
                  </button>
                </form>
              </div>
            ) : mode === 'login' ? (
              <div>
                <h2 className="text-xl font-semibold text-slate-900">Sign in to your account</h2>
                <p className="mt-1.5 text-sm text-slate-500">
                  Access is restricted to administrator-provisioned employee and admin accounts.
                </p>

                {error && (
                  <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                    {error}
                  </div>
                )}

                {recoveryNote && (
                  <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm text-blue-800">
                    {recoveryNote}
                  </div>
                )}

                <form onSubmit={handleLogin} className="mt-6 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="employee@worklink.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-medium text-slate-700">Password</label>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setRecoveryNote(null);
                          setMode('forgot');
                        }}
                        className="text-xs font-medium text-blue-700 hover:text-blue-800"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-10 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400 transition-colors"
                  >
                    {submitting ? 'Signing in...' : 'Sign In'}
                  </button>
                </form>

                <p className="mt-6 text-xs text-slate-500">
                  Need an employee account or access reactivation? Contact your company
                  administrator.
                </p>
              </div>
            ) : mode === 'forgot' ? (
              <div>
                <h2 className="text-xl font-semibold text-slate-900">Account Password Recovery</h2>
                <p className="mt-1.5 text-sm text-slate-500">
                  Enter your registered login email to request a password reset.
                </p>

                {error && (
                  <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                    {error}
                  </div>
                )}
                {recoveryNote && (
                  <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm text-blue-800">
                    {recoveryNote}
                  </div>
                )}

                <form onSubmit={handleForgotPassword} className="mt-6 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Registered Email
                    </label>
                    <input
                      type="email"
                      required
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                      placeholder="name@worklink.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400"
                    >
                      {submitting ? 'Sending...' : 'Request Reset'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('login');
                      }}
                      className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <div>
                <h2 className="text-xl font-semibold text-slate-900">Complete Password Reset</h2>
                <p className="mt-1.5 text-sm text-slate-500">
                  Enter your reset token and choose a strong new password.
                </p>

                {error && (
                  <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                    {error}
                  </div>
                )}
                {recoveryNote && (
                  <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm text-blue-800">
                    {recoveryNote}
                  </div>
                )}

                <form onSubmit={handleCompleteReset} className="mt-6 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Reset Token
                    </label>
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400"
                    >
                      {submitting ? 'Updating...' : 'Update Password'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('login')}
                      className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      <footer className="py-4 px-6 text-center text-xs text-slate-500">
        WORK LINK INTERNATIONAL PVT. LTD. · Employee Collection &amp; Document Portal
      </footer>
    </div>
  );
}
