import { useEffect, useState } from 'react';
import { ClipboardPaste, ExternalLink, Eye, EyeOff, FolderSearch } from 'lucide-react';
import { getMessages } from '../i18n';
import { listWebdavRemoteDirs, openExternalUrl, testWebdavConnection } from '../services/fsBridge';
import { useAppStore } from '../store/appStore';
import {
  DEFAULT_WEBDAV_REMOTE_PATH,
  isWebdavReady,
  JIANGUOYUN_SAFETY_URL,
  JIANGUOYUN_WEBDAV_URL,
  type WebDavProvider,
} from '../types';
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
  const [remoteDirs, setRemoteDirs] = useState<string[] | null>(null);
  const [loadingDirs, setLoadingDirs] = useState(false);
  const [dailyDraft, setDailyDraft] = useState(
    webdav.syncDailyTime !== '' ? webdav.syncDailyTime : '22:00',
  );

  useEffect(() => {
    if (!open) return;
    setTestState('idle');
    setTestError(null);
    setRemoteDirs(null);
    setLoadingDirs(false);
  }, [open]);

  const clearTest = () => {
    setTestState('idle');
    setTestError(null);
  };
  const clearDirsAndTest = () => {
    setRemoteDirs(null);
    clearTest();
  };
  const activeDaily = webdav.syncDailyTime !== '' ? webdav.syncDailyTime : dailyDraft;
  const [dailyHour = '22', dailyMinute = '00'] = activeDaily.split(':');
  const isJianguoyun = webdav.provider === 'jianguoyun';

  const switchProvider = (next: WebDavProvider) => {
    if (next === webdav.provider) return;
    if (next === 'jianguoyun') {
      const trimmedRemote = webdav.remotePath.trim();
      updateWebdavConfig({
        provider: 'jianguoyun',
        url: JIANGUOYUN_WEBDAV_URL,
        ...(trimmedRemote === '' || trimmedRemote === '/'
          ? { remotePath: DEFAULT_WEBDAV_REMOTE_PATH }
          : {}),
      });
    } else {
      updateWebdavConfig({
        provider: 'custom',
        ...(webdav.url === JIANGUOYUN_WEBDAV_URL ? { url: '' } : {}),
      });
    }
    clearDirsAndTest();
  };

  const loadRemoteDirs = () => {
    setLoadingDirs(true);
    clearTest();
    void listWebdavRemoteDirs(useAppStore.getState().webdav).then(
      (dirs) => {
        setLoadingDirs(false);
        setRemoteDirs(dirs);
      },
      (error: unknown) => {
        setLoadingDirs(false);
        setRemoteDirs(null);
        setTestState('fail');
        setTestError(error instanceof Error ? error.message : String(error));
      },
    );
  };

  const pastePassword = () => {
    void navigator.clipboard.readText().then(
      (text) => {
        const trimmed = text.trim();
        if (trimmed === '') return;
        updateWebdavConfig({ password: trimmed });
        clearDirsAndTest();
      },
      () => undefined,
    );
  };

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title={m.webdavTitle}
      contentClassName="flex flex-col gap-3 w-115 max-w-[calc(100vw-48px)] max-h-[calc(100vh-72px)] overflow-auto pt-4.5 px-5.5 pb-4"
    >
      <div className="flex items-center justify-between gap-4 text-[13px]">
        <span>{m.webdavProvider}</span>
        <div className="flex items-center gap-1.5">
          {(
            [
              ['jianguoyun', m.webdavProviderJianguoyun],
              ['custom', m.webdavProviderCustom],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="py-1 px-2.5 border border-border rounded-md text-xs text-muted hover:text-fg hover:bg-hover aria-pressed:text-accent aria-pressed:border-accent aria-pressed:bg-active-bg"
              aria-pressed={webdav.provider === id}
              onClick={() => switchProvider(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {isJianguoyun ? (
        <div className="bg-sidebar border border-border rounded-lg p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 py-1.25 px-3 border border-accent rounded-md text-xs text-accent bg-active-bg hover:bg-hover"
              onClick={() => void openExternalUrl(JIANGUOYUN_SAFETY_URL)}
            >
              <span>{m.webdavJianguoyunAuthBtn}</span>
              <ExternalLink size={13} />
            </button>
            <span className="text-xs text-muted font-mono">dav.jianguoyun.com</span>
          </div>
          <p className="m-0 text-xs/normal text-muted whitespace-pre-line">
            {m.webdavJianguoyunGuide}
          </p>
        </div>
      ) : (
        <label className="flex flex-col gap-1 text-[13px]">
          <span>{m.webdavServerUrl}</span>
          <input
            type="text"
            placeholder="https://dav.example.com/dav/"
            value={webdav.url}
            className="w-full text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
            onChange={(event) => {
              updateWebdavConfig({ url: event.target.value });
              clearDirsAndTest();
            }}
          />
        </label>
      )}
      <label className="flex flex-col gap-1 text-[13px]">
        <span>{isJianguoyun ? m.webdavJianguoyunEmail : m.webdavUsername}</span>
        <input
          type="text"
          placeholder={isJianguoyun ? m.webdavJianguoyunEmailPlaceholder : undefined}
          value={webdav.username}
          className="w-full text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
          onChange={(event) => {
            updateWebdavConfig({ username: event.target.value });
            clearDirsAndTest();
          }}
        />
      </label>
      <label className="flex flex-col gap-1 text-[13px]">
        <span>{isJianguoyun ? m.webdavJianguoyunPassword : m.webdavPassword}</span>
        <span className="flex items-center gap-1.5">
          <input
            type={showPassword ? 'text' : 'password'}
            value={webdav.password}
            className="w-full flex-1 min-w-0 text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
            onChange={(event) => {
              updateWebdavConfig({ password: event.target.value });
              clearDirsAndTest();
            }}
          />
          {isJianguoyun ? (
            <button
              type="button"
              className="inline-flex items-center justify-center size-7 shrink-0 border border-border rounded-md text-muted hover:bg-hover hover:text-fg"
              title={m.webdavPastePassword}
              onClick={pastePassword}
            >
              <ClipboardPaste size={14} />
            </button>
          ) : null}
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
        <span className="flex items-center gap-1.5">
          <input
            type="text"
            value={webdav.remotePath}
            className="w-full flex-1 min-w-0 text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
            onChange={(event) => {
              updateWebdavConfig({ remotePath: event.target.value });
              clearTest();
            }}
          />
          <button
            type="button"
            className="inline-flex items-center gap-1 shrink-0 py-1.25 px-2.5 border border-border rounded-md text-xs text-muted whitespace-nowrap hover:enabled:bg-hover hover:enabled:text-fg disabled:opacity-50 disabled:cursor-default"
            disabled={loadingDirs || !isWebdavReady(webdav)}
            onClick={loadRemoteDirs}
          >
            <FolderSearch size={13} />
            <span>{loadingDirs ? m.webdavLoadingDirs : m.webdavLoadDirs}</span>
          </button>
        </span>
        {remoteDirs !== null && remoteDirs.length > 0 ? (
          <div className="flex flex-col gap-1 pt-0.5">
            <span className="text-xs/normal text-muted">{m.webdavSelectDirHint}</span>
            <div className="flex flex-wrap gap-1.5">
              {remoteDirs.map((dir) => {
                const selected = (webdav.remotePath.trim() || '/') === dir;
                return (
                  <button
                    key={dir}
                    type="button"
                    aria-pressed={selected}
                    className="py-0.75 px-2 border border-border rounded-md text-xs text-muted hover:text-fg hover:bg-hover aria-pressed:text-accent aria-pressed:border-accent aria-pressed:bg-active-bg"
                    onClick={() => {
                      updateWebdavConfig({ remotePath: dir });
                      clearTest();
                    }}
                  >
                    {dir}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        {isJianguoyun ? (
          <span className="text-xs/normal text-muted">{m.webdavJianguoyunRemoteHint}</span>
        ) : null}
      </label>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-4 text-[13px]">
          <span>{m.webdavAutoSync}</span>
          <Switch
            checked={webdav.autoSyncOnSave}
            onCheckedChange={(checked) => updateWebdavConfig({ autoSyncOnSave: checked })}
            ariaLabel={m.webdavAutoSync}
          />
        </div>
        <p className="m-0 text-xs/normal text-muted">{m.webdavAutoSyncHint}</p>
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
        <p className="m-0 text-xs/normal break-words text-[#c2410c]">{lastError}</p>
      ) : null}
      {testState === 'ok' ? (
        <p className="m-0 text-xs/normal text-accent break-words">{m.webdavTestOk}</p>
      ) : null}
      {testState === 'fail' ? (
        <p className="m-0 text-xs/normal text-[#c2410c] break-words">
          {testError ?? m.webdavTestFail}
        </p>
      ) : null}
      {lastSummary !== null ? (
        <div className="m-0 text-xs/normal text-muted break-words">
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
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          className="mr-auto py-1.25 px-3 border border-border rounded-md text-xs whitespace-nowrap hover:enabled:bg-hover disabled:opacity-50 disabled:cursor-default"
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
