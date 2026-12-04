import { useEffect, useRef, useState } from 'react';
import { userPresenceHeartbeat } from '../api/mathApi.js';

const LOGOUT_AFTER_MS = 5 * 60_000;
const WARNING_WINDOW_MS = 60_000;
const HEARTBEAT_INTERVAL_MS = 30_000;

export default function InactivityLogout({ active, pin, onLogout }) {
  const onLogoutRef = useRef(onLogout);
  const [secondsLeft, setSecondsLeft] = useState(null);
  const staySignedInRef = useRef(null);

  // Route changes can replace the logout callback. Keep the idle deadline tied
  // to the sign-in rather than the current screen.
  useEffect(() => {
    onLogoutRef.current = onLogout;
  }, [onLogout]);

  useEffect(() => {
    setSecondsLeft(null);
    if (!active || !pin) return undefined;

    let lastActivityAt = Date.now();
    let timeoutMs = LOGOUT_AFTER_MS;
    let timeoutId;
    let request;
    let signedOut = false;

    const check = () => {
      window.clearTimeout(timeoutId);
      if (signedOut) return;

      const remainingMs = timeoutMs - (Date.now() - lastActivityAt);
      if (remainingMs <= 0) {
        signedOut = true;
        setSecondsLeft(null);
        onLogoutRef.current?.({ reason: 'inactivity', inactiveDurationMs: timeoutMs });
        return;
      }

      const inWarningWindow = remainingMs <= WARNING_WINDOW_MS;
      setSecondsLeft(inWarningWindow ? Math.ceil(remainingMs / 1000) : null);
      const delay = inWarningWindow ? Math.min(remainingMs, 1000) : remainingMs - WARNING_WINDOW_MS;
      timeoutId = window.setTimeout(check, delay);
    };

    const recordActivity = () => {
      // A suspended tab may receive an input event before its overdue timeout.
      if (Date.now() - lastActivityAt >= timeoutMs) check();
      if (signedOut) return;
      lastActivityAt = Date.now();
      check();
    };

    const heartbeat = async () => {
      if (signedOut || request || document.visibilityState !== 'visible') return;
      request = new AbortController();
      const sentActivityAt = lastActivityAt;
      const idleMs = Math.max(0, Date.now() - sentActivityAt);
      try {
        const { remainingMs } = await userPresenceHeartbeat(pin, idleMs, request.signal);
        if (signedOut || lastActivityAt !== sentActivityAt || !Number.isFinite(remainingMs)) return;
        timeoutMs = remainingMs > 0 ? idleMs + remainingMs : Math.min(timeoutMs, idleMs);
        check();
      } catch {
        // The local deadline still applies when the server is unreachable.
      } finally {
        request = null;
      }
    };

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      check();
      void heartbeat();
    };

    const events = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
    events.forEach((eventName) => window.addEventListener(eventName, recordActivity, { passive: true }));
    staySignedInRef.current = recordActivity;
    document.addEventListener('visibilitychange', onVisible);
    const heartbeatId = window.setInterval(heartbeat, HEARTBEAT_INTERVAL_MS);
    check();
    void heartbeat();

    return () => {
      signedOut = true;
      staySignedInRef.current = null;
      request?.abort();
      window.clearTimeout(timeoutId);
      window.clearInterval(heartbeatId);
      events.forEach((eventName) => window.removeEventListener(eventName, recordActivity));
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, pin]);

  if (!active || secondsLeft === null) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-3xl border border-sky-200/30 bg-gradient-to-br from-slate-800 to-blue-950 p-6 text-center text-white shadow-2xl">
        <h2 className="text-2xl font-extrabold">Still there?</h2>
        <p className="mt-3 text-sky-50">You’ll be logged out in {secondsLeft} second{secondsLeft === 1 ? '' : 's'}.</p>
        <button type="button" onClick={() => staySignedInRef.current?.()} className="mt-6 rounded-xl bg-green-500 px-6 py-3 font-bold text-slate-950 transition hover:bg-green-400">
          Stay Signed In
        </button>
      </div>
    </div>
  );
}
