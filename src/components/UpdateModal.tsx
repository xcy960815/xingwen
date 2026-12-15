import { getMessages } from '../i18n';
import * as fsBridge from '../services/fsBridge';
import { useAppStore } from '../store/appStore';
import { Modal } from './ui/Dialog';

export function UpdateModal() {
  const updateModalOpen = useAppStore((state) => state.updateModalOpen);
  const setUpdateModalOpen = useAppStore((state) => state.setUpdateModalOpen);
  const updateInfo = useAppStore((state) => state.updateInfo);
  const updateInstalling = useAppStore((state) => state.updateInstalling);
  const updateStage = useAppStore((state) => state.updateStage);
  const updateProgress = useAppStore((state) => state.updateProgress);
  const installUpdate = useAppStore((state) => state.installUpdate);
  const ignoreUpdateVersion = useAppStore((state) => state.ignoreUpdateVersion);
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);

  const publishedAtTimestamp = updateInfo ? Date.parse(updateInfo.publishedAt) : Number.NaN;

  return (
    <Modal
      open={updateModalOpen && updateInfo !== null && updateInfo.hasUpdate}
      onOpenChange={(open) => {
        if (!updateInstalling) setUpdateModalOpen(open);
      }}
      title={m.updateTitle}
      contentClassName="flex flex-col gap-3 w-120 max-w-[calc(100vw-48px)] max-h-[calc(100vh-72px)] overflow-auto pt-4.5 px-5.5 pb-4"
    >
      {updateInfo !== null && updateInfo.hasUpdate ? (
        <>
          <p className="m-0 text-[13px] text-muted">
            {`v${updateInfo.currentVersion} → v${updateInfo.latestVersion}`}
            {!Number.isNaN(publishedAtTimestamp)
              ? ` · ${new Date(publishedAtTimestamp).toLocaleString(locale === 'en' ? 'en' : 'zh-CN')}`
              : ''}
          </p>
          <div className="max-h-55 overflow-y-auto p-2.5 bg-bg border border-border rounded-md text-xs/relaxed whitespace-pre-wrap wrap-break-word">
            {updateInfo.notes.trim() !== '' ? updateInfo.notes : m.updateNoNotes}
          </div>
          {updateInstalling ? (
            <div className="flex flex-col gap-1.5">
              <div className="text-xs text-muted">
                {updateStage === 'restarting'
                  ? m.updateRestarting
                  : m.updateDownloading(updateProgress)}
              </div>
              <div className="h-1.5 w-full bg-hover rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent transition-[width] duration-150"
                  style={{ width: `${updateProgress ?? 100}%` }}
                />
              </div>
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={updateInstalling}
              className="py-1.25 px-3 bg-accent text-white border border-accent rounded-md text-xs whitespace-nowrap hover:enabled:opacity-90 disabled:opacity-50 disabled:cursor-default"
              onClick={() => void installUpdate()}
            >
              {m.updateInstallNow}
            </button>
            <button
              type="button"
              disabled={updateInstalling}
              className="py-1.25 px-3 border border-border rounded-md text-xs whitespace-nowrap hover:enabled:bg-hover disabled:opacity-50 disabled:cursor-default"
              onClick={() => void fsBridge.openExternalUrl(updateInfo.releaseUrl)}
            >
              {m.updateViewRelease}
            </button>
            <button
              type="button"
              disabled={updateInstalling}
              className="py-1.25 px-3 border border-border rounded-md text-xs whitespace-nowrap hover:enabled:bg-hover disabled:opacity-50 disabled:cursor-default"
              onClick={() => ignoreUpdateVersion(updateInfo.latestVersion)}
            >
              {m.updateIgnore}
            </button>
            <button
              type="button"
              disabled={updateInstalling}
              className="py-1.25 px-3 border border-border rounded-md text-xs whitespace-nowrap hover:enabled:bg-hover disabled:opacity-50 disabled:cursor-default"
              onClick={() => setUpdateModalOpen(false)}
            >
              {m.updateLater}
            </button>
          </div>
        </>
      ) : null}
    </Modal>
  );
}
