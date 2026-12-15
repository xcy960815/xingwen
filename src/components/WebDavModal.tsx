import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { getMessages } from '../i18n';
import { testWebdavConnection } from '../services/fsBridge';
import { useAppStore } from '../store/appStore';
import { Modal } from './ui/Dialog';
import { Select } from './ui/Select';
import { Switch } from './ui/Switch';

const HOURS = Array.from({ length: 24 }, (_, i) => {
  const v = String(i).padStart(2, '0');
  return { value: v, label: v };
});
const MINUTES = Array.from({ length: 60 }, (_, i) => {
  const v = String(i).padStart(2, '0');
  return { value: v, label: v };
});

export function WebDavModal() {
  const open = useAppStore((state) => state.webdavModalOpen);
  const setOpen = useAppStore((state) => state.setWebdavModalOpen);
  const webdav = useAppStore((state) => state.webdav);
  const updateWebdavConfig = useAppStore((state) => state.updateWebdavConfig);
  const folderPath = useAppStore((state) => state.folderPath);
  const syncing = useAppStore((state) => state.webdavSyncing);
  const lastSummary = useAppStore((state) => state.webdavLastSummary);
  const lastError = useAppStore((state) => state.webdavLastError);
  const lastAt = useAppStore((state) => state.webdavLastSyncAt);
  const syncWebdav = useAppStore((state) => state.syncWebdav);
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  const [showPassword, setShowPassword] = useState(false);
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [testError, setTestError] = useState<string | null>(null);
  const [dailyDraft, setDailyDraft] = useState(
    webdav.syncDailyTime !== '' ? webdav.syncDailyTime : '22:00',
  );

  useEffect(() => {
    if (!open) return;
    setTestState('idle');
    setTestError(null);
  }, [open]);

  const clearTest = () => {
    setTestState('idle');
    setTestError(null);
  };
  const activeDaily = webdav.syncDailyTime !== '' ? webdav.syncDailyTime : dailyDraft;
  const [dailyHour = '22', dailyMinute = '00'] = activeDaily.split(':');

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title={m.webdavTitle}
      contentClassName="flex flex-col gap-3 w-115 max-w-[calc(100vw-48px)] max-h-[calc(100vh-72px)] overflow-auto pt-4.5 px-5.5 pb-4"
    >
      <label className="flex flex-col gap-1 text-[13px]">
        <span>{m.webdavServerUrl}</span>
        <input
          type="text"
          placeholder="https://dav.jianguoyun.com/dav/"
          value={webdav.url}
          className="w-full text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
          onChange={(event) => {
            updateWebdavConfig({ url: event.target.value });
            clearTest();
          }}
        />
      </label>
      <label className="flex flex-col gap-1 text-[13px]">
        <span>{m.webdavUsername}</span>
        <input
          type="text"
          value={webdav.username}
          className="w-full text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
          onChange={(event) => {
            updateWebdavConfig({ username: event.target.value });
            clearTest();
          }}
        />
      </label>
      <label className="flex flex-col gap-1 text-[13px]">
        <span>{m.webdavPassword}</span>
        <span className="flex items-center gap-1.5">
          <input
            type={showPassword ? 'text' : 'password'}
            value={webdav.password}
            className="w-full flex-1 min-w-0 text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
            onChange={(event) => {
              updateWebdavConfig({ password: event.target.value });
              clearTest();
            }}
          />
          <button
            type="button"
            className="inline-flex items-center justify-center size-7 shrink-0 border border-border rounded-md text-muted hover:bg-hover hover:text-fg"
            title={showPassword ? m.webdavHidePassword : m.webdavShowPassword}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </span>
      </label>
      <label className="flex flex-col gap-1 text-[13px]">
        <span>{m.webdavRemotePath}</span>
        <input
          type="text"
          value={webdav.remotePath}
          className="w-full text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
          onChange={(event) => {
            updateWebdavConfig({ remotePath: event.target.value });
            clearTest();
          }}
        />
      </label>
      <div className="flex items-center justify-between gap-4 text-[13px]">
        <span>{m.webdavAutoSync}</span>
        <Switch
          checked={webdav.autoSyncOnSave}
          onCheckedChange={(checked) => updateWebdavConfig({ autoSyncOnSave: checked })}
          ariaLabel={m.webdavAutoSync}
        />
      </div>
      <div className="flex items-center justify-between gap-4 text-[13px]">
        <span>{m.webdavIntervalSync}</span>
        <Select
          triggerClassName="min-w-30"
          value={String(webdav.syncIntervalMinutes)}
          onValueChange={(v) => updateWebdavConfig({ syncIntervalMinutes: Number(v) })}
          options={[
            { value: '0', label: m.webdavScheduleOff },
            ...[5, 15, 30, 60].map((n) => ({ value: String(n), label: m.webdavEveryMinutes(n) })),
          ]}
          ariaLabel={m.webdavIntervalSync}
        />
      </div>
      <div className="flex items-center justify-between gap-4 text-[13px]">
        <span>{m.webdavDailySync}</span>
        <div className="flex items-center gap-2">
          <Select
            triggerClassName="w-15.5"
            disabled={webdav.syncDailyTime === ''}
            value={dailyHour}
            onValueChange={(hour) => {
              const next = `${hour}:${dailyMinute}`;
              setDailyDraft(next);
              updateWebdavConfig({ syncDailyTime: next });
            }}
            options={HOURS}
            ariaLabel={m.webdavDailySync}
          />
          :
          <Select
            triggerClassName="w-15.5"
            disabled={webdav.syncDailyTime === ''}
            value={dailyMinute}
            onValueChange={(minute) => {
              const next = `${dailyHour}:${minute}`;
              setDailyDraft(next);
              updateWebdavConfig({ syncDailyTime: next });
            }}
            options={MINUTES}
            ariaLabel={m.webdavDailySync}
          />
          <Switch
            checked={webdav.syncDailyTime !== ''}
            onCheckedChange={(checked) =>
              updateWebdavConfig({ syncDailyTime: checked ? dailyDraft : '' })
            }
            ariaLabel={m.webdavDailySync}
          />
        </div>
      </div>
      <p className="m-0 text-xs/normal text-muted break-all">
        {m.webdavWorkspace}
        {' · '}
        {folderPath ?? m.noFolderOpened}
      </p>
      {lastError !== null ? (
        <p className="m-0 text-xs/normal break-all text-[#c2410c]">{lastError}</p>
      ) : null}
      {lastSummary !== null ? (
        <div className="m-0 text-xs/normal text-muted break-all">
          <div>
            {m.webdavLastSummary}
            {lastAt !== null
              ? ` · ${new Date(lastAt).toLocaleString(locale === 'en' ? 'en' : 'zh-CN')}`
              : ''}
          </div>
          <div>{m.webdavSummary(lastSummary)}</div>
          {lastSummary.conflicts.length > 0 ? (
            <div>{m.webdavConflicts(lastSummary.conflicts)}</div>
          ) : null}
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="py-1.25 px-3 border border-border rounded-md text-xs whitespace-nowrap hover:enabled:bg-hover disabled:opacity-50 disabled:cursor-default"
          disabled={testState === 'testing'}
          onClick={() => {
            setTestState('testing');
            setTestError(null);
            void testWebdavConnection(useAppStore.getState().webdav).then(
              () => setTestState('ok'),
              (error: unknown) => {
                setTestState('fail');
                setTestError(error instanceof Error ? error.message : String(error));
              },
            );
          }}
        >
          {testState === 'testing' ? m.webdavTesting : m.webdavTest}
        </button>
        {testState === 'ok' ? (
          <span className="flex-1 min-w-0 text-xs text-accent break-all">{m.webdavTestOk}</span>
        ) : null}
        {testState === 'fail' ? (
          <span className="flex-1 min-w-0 text-xs text-[#c2410c] break-all">
            {testError ?? m.webdavTestFail}
          </span>
        ) : null}
        <button
          type="button"
          className="py-1.25 px-3 border border-border rounded-md text-xs whitespace-nowrap hover:enabled:bg-hover disabled:opacity-50 disabled:cursor-default"
          disabled={syncing}
          onClick={() => void syncWebdav()}
        >
          {syncing ? m.webdavSyncing : m.webdavSync}
        </button>
        <button
          type="button"
          className="py-1.25 px-3 border border-border rounded-md text-xs whitespace-nowrap hover:enabled:bg-hover disabled:opacity-50 disabled:cursor-default"
          onClick={() => setOpen(false)}
        >
          {m.close}
        </button>
      </div>
    </Modal>
  );
}
