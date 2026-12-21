import { useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import * as fsBridge from '../services/fsBridge';
import { useAppStore } from '../store/appStore';

const POLL_INTERVAL_MS = 5 * 60_000;
const HOUR_MS = 3_600_000;

export function isUpdateCheckDue(
  nowMs: number,
  lastCheckedAtMs: number | null,
  intervalHours: number,
): boolean {
  if (intervalHours <= 0 || lastCheckedAtMs === null) return false;
  return nowMs - lastCheckedAtMs >= intervalHours * HOUR_MS;
}

export function useUpdateScheduler(): void {
  const intervalHours = useAppStore((state) => state.preferences.updateCheckIntervalHours);
  const isMainWindow = fsBridge.isTauri() && getCurrentWindow().label === 'main';
  const startedAtRef = useRef(Date.now());

  useEffect(() => {
    if (!isMainWindow || !useAppStore.getState().preferences.checkUpdatesOnStartup) return;
    const timer = setTimeout(() => {
      void useAppStore.getState().checkForUpdates({ silent: true });
    }, 3000);
    return () => clearTimeout(timer);
  }, [isMainWindow]);

  useEffect(() => {
    if (!isMainWindow || intervalHours <= 0) return;
    const maybeCheck = () => {
      const state = useAppStore.getState();
      if (state.updateChecking || state.updateInstalling) return;
      if (state.updateInfo?.hasUpdate && !state.updateBannerDismissed) return;
      const baseline = state.lastUpdateCheckedAt ?? startedAtRef.current;
      if (!isUpdateCheckDue(Date.now(), baseline, intervalHours)) return;
      void state.checkForUpdates({ silent: true });
    };
    const timer = setInterval(maybeCheck, POLL_INTERVAL_MS);
    window.addEventListener('focus', maybeCheck);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', maybeCheck);
    };
  }, [isMainWindow, intervalHours]);
}
