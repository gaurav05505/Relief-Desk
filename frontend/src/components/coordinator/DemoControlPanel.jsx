import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  configureDemoSimulation,
  enterDemoCoordinator,
  getDemoStatus,
  pauseDemoSimulation,
  resetDemoSimulation,
  resumeDemoSimulation,
  startDemoSimulation,
} from '../../services/coordinatorApi';
import { setStoredOrgId, setStoredToken } from '../../services/apiClient';
import { formatRelativeTime } from './coordinatorUtils';

const DemoControlPanel = ({
  open = false,
  activeOrgId = null,
  liveEvents = [],
  onClose,
  onAfterReset,
  onDemoSessionActivated,
}) => {
  const [demoState, setDemoState] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [delayMs, setDelayMs] = useState(3000);
  const [rejectFirstOffer, setRejectFirstOffer] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getDemoStatus();
      if (res?.data) {
        setDemoState(res.data);
        setDelayMs(res.data.responseDelayMs || 3000);
        setRejectFirstOffer(Boolean(res.data.rejectFirstOffer));
      }
    } catch (err) {
      setError(err?.message || 'Demo simulation unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    const init = async () => {
      await Promise.resolve();
      if (!cancelled) await loadStatus();
    };
    init();
    return () => {
      cancelled = true;
    };
  }, [open, loadStatus]);

  if (!open) return null;

  const switchToDemoOrg = async () => {
    const demoRes = await enterDemoCoordinator();
    if (demoRes?.token && demoRes?.user) {
      setStoredToken(demoRes.token);
      if (demoRes.organization?.id) {
        setStoredOrgId(demoRes.organization.id);
      }
      if (demoRes.organization?.slug) {
        window.localStorage.setItem('rd_victim_org_slug', demoRes.organization.slug);
      }
      if (demoRes.simulation) {
        setDemoState(demoRes.simulation);
      }
      onDemoSessionActivated?.(demoRes.user, demoRes.organization?.id || null);
    }
  };

  const runAction = async (actionKey, fn) => {
    setBusy(actionKey);
    setError('');
    try {
      if (
        actionKey === 'start' &&
        demoState?.demoOrgId &&
        activeOrgId !== demoState.demoOrgId
      ) {
        await switchToDemoOrg();
      }
      const res = await fn();
      if (res?.data) setDemoState(res.data);
      if (
        actionKey === 'start' &&
        res?.data?.demoOrgId &&
        activeOrgId !== res.data.demoOrgId
      ) {
        await switchToDemoOrg();
      }
      if (actionKey === 'reset') {
        onAfterReset?.();
      }
    } catch (err) {
      setError(err?.message || `Action '${actionKey}' failed.`);
    } finally {
      setBusy('');
    }
  };

  const isViewingDifferentOrg =
    Boolean(demoState?.demoOrgId) && activeOrgId !== demoState.demoOrgId;

  const mergedEvents = (() => {
    const base = demoState?.events || [];
    const seen = new Set(base.map((e) => e.id));
    const extras = liveEvents.filter((e) => !seen.has(e.id));
    return [...extras, ...base].slice(0, 40);
  })();

  const status = demoState?.status || 'idle';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Live Demo Simulation Controls"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[26px] bg-[#171717] p-5 text-white shadow-xl space-y-4 max-h-[88dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold">Live Demo Simulation</h2>
              <span className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[10.5px] font-medium text-[#FF8589] capitalize">
                {status}
              </span>
            </div>
            <p className="text-xs text-[#8E8E8E] mt-0.5">
              Simulated Demo NGO only — never modifies real organizations or sends real SMS/emails.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close demo controls"
            className="w-8 h-8 rounded-full bg-[#202020] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 px-3.5 py-2 text-xs text-[#FF8589]">
            {error}
          </div>
        )}

        {isViewingDifferentOrg && (
          <div className="rounded-2xl bg-[#202020] border border-[#FF8589]/40 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#E0E0E0]">
              You are currently viewing another organization. Switch to Demo NGO to see live demo incidents.
            </span>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => runAction('switch', switchToDemoOrg)}
              className="rounded-full bg-[#FF8589] px-3 py-1 text-[11px] font-semibold text-[#171717] hover:bg-[#ff7277] cursor-pointer"
            >
              Switch to Demo NGO
            </button>
          </div>
        )}

        {/* Controls */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            disabled={Boolean(busy) || status === 'running'}
            onClick={() => runAction('start', startDemoSimulation)}
            className="h-10 rounded-full bg-[#FF8589] text-[#171717] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#ff7277] disabled:opacity-45 cursor-pointer"
          >
            {busy === 'start' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            Start
          </button>

          <button
            type="button"
            disabled={Boolean(busy) || status !== 'running'}
            onClick={() => runAction('pause', pauseDemoSimulation)}
            className="h-10 rounded-full bg-[#202020] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#2a2a2a] disabled:opacity-45 cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5" />
            Pause
          </button>

          <button
            type="button"
            disabled={Boolean(busy) || status !== 'paused'}
            onClick={() => runAction('resume', resumeDemoSimulation)}
            className="h-10 rounded-full bg-[#202020] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#2a2a2a] disabled:opacity-45 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 text-[#FF8589]" />
            Resume
          </button>

          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => runAction('reset', resetDemoSimulation)}
            className="h-10 rounded-full bg-[#202020] text-[#FF8589] text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#2a2a2a] disabled:opacity-45 cursor-pointer"
          >
            {busy === 'reset' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            Reset
          </button>
        </div>

        {/* Delay & Rules */}
        <div className="rounded-[20px] bg-[#202020] p-3.5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="demo-delay-range" className="text-[#C8C8C8]">
              Stage timing pace (3000 ms = realistic 1x)
            </label>
            <span className="font-mono text-[#FF8589]">{delayMs} ms</span>
          </div>
          <input
            id="demo-delay-range"
            type="range"
            min={500}
            max={6000}
            step={250}
            value={delayMs}
            onChange={(e) => setDelayMs(Number(e.target.value))}
            className="w-full accent-[#FF8589] cursor-pointer"
          />

          <label className="flex items-center justify-between gap-2 text-xs text-[#C8C8C8] cursor-pointer">
            <span>Simulate 1st volunteer rejecting & reassigning</span>
            <input
              type="checkbox"
              checked={rejectFirstOffer}
              onChange={(e) => setRejectFirstOffer(e.target.checked)}
              className="accent-[#FF8589] w-4 h-4"
            />
          </label>

          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() =>
              runAction('config', () =>
                configureDemoSimulation({
                  responseDelayMs: delayMs,
                  rejectFirstOffer,
                }),
              )
            }
            className="w-full h-9 rounded-full bg-[#171717] text-xs font-medium text-white hover:bg-[#282828] cursor-pointer"
          >
            Apply Simulation Config
          </button>
        </div>

        <div className="rounded-[20px] bg-[#202020] p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-white">
              <Activity className="w-3.5 h-3.5 text-[#FF8589]" />
              Simulation Event History
            </span>
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FF8589]" />}
          </div>

          {mergedEvents.length === 0 ? (
            <p className="text-[11px] text-[#8E8E8E] py-2">
              Start simulation, then submit an emergency on Victim View (`?demo=true`).
            </p>
          ) : (
            <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {mergedEvents.map((evt) => (
                <li
                  key={evt.id}
                  className="rounded-xl bg-[#171717] px-3 py-2 text-[11px] flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 text-[#FF8589] font-medium">
                      <ShieldCheck className="w-3 h-3" />
                      [SIMULATED]
                    </span>{' '}
                    <span className="text-[#E0E0E0]">{evt.message}</span>
                  </div>
                  <span className="text-[10px] text-[#777777] shrink-0">
                    {formatRelativeTime(evt.timestamp)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default DemoControlPanel;
