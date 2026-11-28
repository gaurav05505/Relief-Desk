import React, { useState } from 'react';
import { ArrowLeft, Loader2, ShieldAlert } from 'lucide-react';
import { loginCoordinator, registerOrganizationAdmin } from '../../services/authApi';
import { enterDemoCoordinator } from '../../services/coordinatorApi';
import { setStoredOrgId, setStoredToken } from '../../services/apiClient';

const CoordinatorAuthView = ({ onAuthenticated, onBackToVictim }) => {
  const [mode, setMode] = useState('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [organizationSlug, setOrganizationSlug] = useState('');
  const [region, setRegion] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const response =
        mode === 'login'
          ? await loginCoordinator({ email: email.trim(), password })
          : await registerOrganizationAdmin({
              name: name.trim(),
              email: email.trim(),
              password,
              organizationName: organizationName.trim(),
              organizationSlug: organizationSlug.trim().toLowerCase(),
              region: region.trim(),
            });

      const user = response?.user;
      if (!user || !['admin', 'coordinator'].includes(user.role)) {
        setError('This portal requires an admin or coordinator account.');
        return;
      }

      onAuthenticated?.(user);
    } catch (err) {
      setError(err?.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#111111] text-[#202020] flex flex-col">
      <header className="w-full px-4 sm:px-6 py-4 flex items-center justify-between max-w-4xl mx-auto">
        {onBackToVictim ? (
          <button
            type="button"
            onClick={onBackToVictim}
            className="inline-flex items-center gap-2 rounded-full bg-[#1C1C1C] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262626] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            <ArrowLeft className="w-4 h-4" />
            Victim Interface
          </button>
        ) : (
          <div />
        )}
        <span className="text-xs font-medium text-[#8E8E8E]">Relief Desk Portal</span>
      </header>

      <main className="flex-1 bg-[#D3D3D3] rounded-t-[32px] px-4 py-8 sm:py-12 flex items-center justify-center">
        <div className="w-full max-w-md bg-[#171717] rounded-[28px] p-6 sm:p-7 text-white shadow-lg">
          <div className="flex items-center gap-3 mb-5">
            <span className="w-11 h-11 rounded-full bg-[#202020] text-[#FF8589] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">
                {mode === 'login' ? 'Coordinator Sign In' : 'Register Organization'}
              </h1>
              <p className="text-xs text-[#8E8E8E]">
                Connect to your Relief Desk organization workspace
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 bg-[#202020] p-1 rounded-full mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`rounded-full py-2 text-xs font-medium transition cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#FF8589] text-[#171717]'
                  : 'text-[#C8C8C8] hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`rounded-full py-2 text-xs font-medium transition cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#FF8589] text-[#171717]'
                  : 'text-[#C8C8C8] hover:text-white'
              }`}
            >
              New Organization
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 px-3.5 py-2.5 text-xs text-[#FF8589]"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="coord-name" className="block text-xs text-[#C8C8C8] mb-1">
                    Full Name
                  </label>
                  <input
                    id="coord-name"
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Coordinator name"
                    className="w-full rounded-2xl bg-[#202020] px-3.5 py-2.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="org-name" className="block text-xs text-[#C8C8C8] mb-1">
                      Organization Name
                    </label>
                    <input
                      id="org-name"
                      type="text"
                      required
                      minLength={2}
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder="Noida Relief Org"
                      className="w-full rounded-2xl bg-[#202020] px-3.5 py-2.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                    />
                  </div>
                  <div>
                    <label htmlFor="org-slug" className="block text-xs text-[#C8C8C8] mb-1">
                      Organization Slug
                    </label>
                    <input
                      id="org-slug"
                      type="text"
                      required
                      pattern="[a-z0-9-]+"
                      value={organizationSlug}
                      onChange={(e) => setOrganizationSlug(e.target.value)}
                      placeholder="noida-relief"
                      className="w-full rounded-2xl bg-[#202020] px-3.5 py-2.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="org-region" className="block text-xs text-[#C8C8C8] mb-1">
                    Region
                  </label>
                  <input
                    id="org-region"
                    type="text"
                    required
                    minLength={2}
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="Greater Noida"
                    className="w-full rounded-2xl bg-[#202020] px-3.5 py-2.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="coord-email" className="block text-xs text-[#C8C8C8] mb-1">
                Email Address
              </label>
              <input
                id="coord-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="coordinator@organization.org"
                className="w-full rounded-2xl bg-[#202020] px-3.5 py-2.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
              />
            </div>

            <div>
              <label htmlFor="coord-password" className="block text-xs text-[#C8C8C8] mb-1">
                Password
              </label>
              <input
                id="coord-password"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
                className="w-full rounded-2xl bg-[#202020] px-3.5 py-2.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 w-full rounded-full bg-[#FF8589] py-3 text-sm font-semibold text-[#171717] hover:bg-[#ff7277] active:scale-[0.99] disabled:opacity-60 transition inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'login' ? 'Sign In to Operations' : 'Create Organization & Sign In'}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                setError('');
                setLoading(true);
                try {
                  const res = await enterDemoCoordinator();
                  if (res?.token && res?.user) {
                    setStoredToken(res.token);
                    if (res.organization?.id) setStoredOrgId(res.organization.id);
                    onAuthenticated?.(res.user);
                  }
                } catch (err) {
                  setError(err?.message || 'Unable to start Demo NGO session.');
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full rounded-full bg-[#202020] py-2.5 text-xs font-medium text-[#FF8589] border border-[#FF8589]/35 hover:bg-[#2a2a2a] disabled:opacity-60 transition cursor-pointer"
            >
              Enter Live Demo NGO (Simulated)
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};

export default CoordinatorAuthView;
