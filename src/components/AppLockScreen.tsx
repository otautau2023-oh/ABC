import { useEffect, useState } from 'react';
import { Lock, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { setAccessToken } from '../lib/apiClient';
import { PWAInstallButton } from './PWAInstallButton';

interface AppLockScreenProps {
  onUnlocked: (username: string) => void;
}

export function AppLockScreen({ onUnlocked }: AppLockScreenProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [isClaimed, setIsClaimed] = useState(true);
  const [envConfigured, setEnvConfigured] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/access/status')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setEnvConfigured(Boolean(data.envConfigured));
        setIsClaimed(Boolean(data.claimed));
      })
      .catch(() => {
        if (!active) return;
        setIsClaimed(true);
        setError('Unable to reach server. Please refresh and try again.');
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmedUser = username.trim();
    const trimmedPass = password.trim();
    if (!trimmedUser || !trimmedPass) {
      setError('Enter both username and password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/access/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: trimmedUser, password: trimmedPass }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        if (res.status === 428) {
          setIsClaimed(false);
        }
        setError(data.error || 'Invalid username or password.');
        return;
      }
      setAccessToken(data.token);
      setPassword('');
      onUnlocked(data.username || trimmedUser);
    } catch {
      setError('Could not connect to server to verify login.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmedUser = username.trim();
    const trimmedPass = password.trim();
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(trimmedUser)) {
      setError('Username must be 3 to 32 letters, numbers, dots, or dashes.');
      return;
    }
    if (trimmedPass.length < 4 || trimmedPass.length > 64) {
      setError('Password must be 4 to 64 characters.');
      return;
    }
    if (trimmedPass !== confirmPassword.trim()) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/access/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: trimmedUser, password: trimmedPass }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setError(data.error || 'Could not save access login.');
        return;
      }
      setAccessToken(data.token);
      setIsClaimed(true);
      setPassword('');
      setConfirmPassword('');
      onUnlocked(data.username || trimmedUser);
    } catch {
      setError('Could not connect to server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F5F1] text-[#1A1E1D] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-2 rounded-2xl border border-[#D9D5C9] bg-white shadow-xl overflow-hidden">
        {/* Left Heritage Pub Visual Panel */}
        <div className="relative hidden lg:flex flex-col justify-between p-8 bg-[#143A32] text-white min-h-[500px]">
          <img
            src="/src/assets/images/otautau_pub_hero_1798268554758.jpg"
            alt="Otautau Hotel bar and dining room"
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
          <div className="relative z-10">
            <p className="font-display text-3xl font-bold tracking-tight text-white">
              Otautau Hotel
            </p>
            <p className="mt-1 text-xs uppercase tracking-widest text-[#E5C287]">
              Southland NZ · Restricted POS Access
            </p>
          </div>
          <div className="relative z-10 space-y-2 border-t border-white/20 pt-5">
            <p className="font-display text-2xl font-semibold leading-tight text-white">
              Authorised Staff &amp; Management Only
            </p>
            <p className="text-sm text-white/80">
              Sign in with your access username and password to open the ordering menu, tabs, kitchen dockets, and reports.
            </p>
          </div>
        </div>

        {/* Right Sign-In / First-Run Setup Form */}
        <div className="flex flex-col justify-center p-6 sm:p-10">
          <div className="lg:hidden mb-6 pb-4 border-b border-[#ECEAE3]">
            <p className="font-display text-3xl font-bold tracking-tight text-[#143A32]">
              Otautau Hotel
            </p>
            <p className="text-xs uppercase tracking-widest text-[#B87A2A] font-medium">
              Restricted POS Access
            </p>
          </div>

          {statusLoading ? (
            <div className="py-12 text-center text-sm text-[#5B615E]">
              Checking access lock...
            </div>
          ) : isClaimed ? (
            <form onSubmit={handleLogin} className="space-y-5">
              <div className="space-y-1.5">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#143A32]/10 text-[#143A32]">
                  <Lock className="h-5 w-5" />
                </div>
                <h1 className="font-display text-3xl font-bold text-[#1A1E1D]">
                  Sign In to Continue
                </h1>
                <p className="text-sm text-[#5B615E]">
                  Enter your authorised username and password to unlock the app.
                </p>
              </div>

              <div className="space-y-3.5">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#5B615E]">
                    Username
                  </span>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username"
                    autoComplete="username"
                    autoFocus
                    className="w-full rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3.5 py-2.5 text-sm text-[#1A1E1D] focus:border-[#143A32] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#5B615E]">
                    Password
                  </span>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      autoComplete="current-password"
                      className="w-full rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3.5 py-2.5 pr-10 text-sm text-[#1A1E1D] focus:border-[#143A32] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#5B615E] hover:text-[#1A1E1D] cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </label>
              </div>

              {error && (
                <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] disabled:opacity-50 cursor-pointer"
              >
                <KeyRound className="h-4 w-4" />
                {submitting ? 'Verifying...' : 'Unlock App'}
              </button>

              {!envConfigured && (
                <p className="text-[11px] leading-relaxed text-[#5B615E]">
                  Session login is active. Set <span className="font-mono">APP_ACCESS_USERNAME</span> and{' '}
                  <span className="font-mono">APP_ACCESS_PASSWORD</span> in Settings → Secrets to keep these credentials across server restarts.
                </p>
              )}
            </form>
          ) : (
            <form onSubmit={handleClaim} className="space-y-4">
              <div className="space-y-1.5">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#B87A2A]/15 text-[#B87A2A]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <h1 className="font-display text-3xl font-bold text-[#1A1E1D]">
                  Set Up App Lock
                </h1>
                <p className="text-sm text-[#5B615E]">
                  Create your access username and password to lock the app. Only people with these details will be able to enter.
                </p>
              </div>

              <div className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#5B615E]">
                    Access Username
                  </span>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Choose username (3–32 chars)"
                    autoComplete="username"
                    autoFocus
                    className="w-full rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3.5 py-2.5 text-sm text-[#1A1E1D] focus:border-[#143A32] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#5B615E]">
                    Access Password
                  </span>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Choose password (4+ chars)"
                      autoComplete="new-password"
                      className="w-full rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3.5 py-2.5 pr-10 text-sm text-[#1A1E1D] focus:border-[#143A32] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#5B615E] hover:text-[#1A1E1D] cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#5B615E]">
                    Confirm Password
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    className="w-full rounded-md border border-[#D9D5C9] bg-[#F6F5F1] px-3.5 py-2.5 text-sm text-[#1A1E1D] focus:border-[#143A32] focus:bg-white focus:outline-none"
                  />
                </label>
              </div>

              {error && (
                <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#143A32] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0E2B25] disabled:opacity-50 cursor-pointer"
              >
                <Lock className="h-4 w-4" />
                {submitting ? 'Saving & Unlocking...' : 'Set Lock & Enter App'}
              </button>

              <p className="text-[11px] leading-relaxed text-[#5B615E]">
                Stored securely as a hashed credential on the server. Add{' '}
                <span className="font-mono">APP_ACCESS_USERNAME</span> and{' '}
                <span className="font-mono">APP_ACCESS_PASSWORD</span> in Settings → Secrets to make them permanent across deployments.
              </p>
            </form>
          )}

          <div className="mt-5 flex justify-end">
            <PWAInstallButton compact />
          </div>
        </div>
      </div>
    </div>
  );
}
