import { useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import * as fsBridge from '../services/fsBridge';
import { useAppStore } from '../store/appStore';

export function matchDailySyncSlot(
  now: Date,
  targetTime: string,
  lastTriggeredSlot: string | null,
): string | null {
  if (targetTime === '') return null;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  if (hhmm !== targetTime) return null;
  const slot = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${hhmm}`;
  if (lastTriggeredSlot === slot) return null;
  return slot;
}

export function useWebdavScheduler(): void {
  const syncIntervalMinutes = useAppStore((state) => state.webdav.syncIntervalMinutes);
  const syncDailyTime = useAppStore((state) => state.webdav.syncDailyTime);
  const url = useAppStore((state) => state.webdav.url);
  const folderPath = useAppStore((state) => state.folderPath);
  const isMainWindow = !fsBridge.isTauri() || getCurrentWindow().label === 'main';
  const hasUrl = url.trim() !== '';
  const lastDailySlotRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isMainWindow || !hasUrl || folderPath === null || syncIntervalMinutes <= 0) return;
    const timer = setInterval(() => {
      void useAppStore.getState().syncWebdav({ silent: true });
    }, syncIntervalMinutes * 60_000);
    return () => clearInterval(timer);
  }, [isMainWindow, hasUrl, folderPath, syncIntervalMinutes]);

  useEffect(() => {
    lastDailySlotRef.current = null;
  }, [syncDailyTime]);

  useEffect(() => {
    if (!isMainWindow || !hasUrl || folderPath === null || syncDailyTime === '') return;
    const timer = setInterval(() => {
      const slot = matchDailySyncSlot(new Date(), syncDailyTime, lastDailySlotRef.current);
      if (slot === null) return;
      lastDailySlotRef.current = slot;
      void useAppStore.getState().syncWebdav({ silent: true });
    }, 15_000);
    return () => clearInterval(timer);
  }, [isMainWindow, hasUrl, folderPath, syncDailyTime]);
}
