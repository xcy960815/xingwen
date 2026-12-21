import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { getMessages } from '../i18n';
import { useAppStore } from '../store/appStore';
import { Modal } from './ui/Dialog';

type DialogRequest =
  | { kind: 'confirm'; message: string; resolve: (ok: boolean) => void }
  | {
      kind: 'prompt';
      title: string;
      defaultValue: string;
      resolve: (value: string | null) => void;
    };

const useDialogStore = create<{ request: DialogRequest | null }>(() => ({ request: null }));

function dismiss() {
  const current = useDialogStore.getState().request;
  if (current === null) return;
  if (current.kind === 'confirm') current.resolve(false);
  else current.resolve(null);
  useDialogStore.setState({ request: null });
}

export function openConfirmDialog(message: string): Promise<boolean> {
  dismiss();
  return new Promise((resolve) => {
    useDialogStore.setState({ request: { kind: 'confirm', message, resolve } });
  });
}

export function openPromptDialog(title: string, defaultValue = ''): Promise<string | null> {
  dismiss();
  return new Promise((resolve) => {
    useDialogStore.setState({ request: { kind: 'prompt', title, defaultValue, resolve } });
  });
}

export function AppDialog() {
  const request = useDialogStore((state) => state.request);
  const locale = useAppStore((state) => state.locale);
  const m = getMessages(locale);
  const [value, setValue] = useState('');

  useEffect(() => {
    if (request?.kind === 'prompt') setValue(request.defaultValue);
  }, [request]);

  return (
    <Modal
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
      title={request?.kind === 'prompt' ? request.title : m.confirm}
      visuallyHiddenTitle={request?.kind === 'confirm'}
      contentClassName="flex flex-col gap-3 w-100 max-w-[calc(100vw-48px)] pt-4.5 px-5.5 pb-4"
    >
      {request?.kind === 'confirm' ? (
        <>
          <p className="m-0 text-[13px] text-fg leading-relaxed whitespace-pre-line">
            {request.message}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="py-1.25 px-3 border border-border rounded-md text-xs hover:bg-hover"
              onClick={dismiss}
            >
              {m.cancel}
            </button>
            <button
              type="button"
              className="py-1.25 px-3 border border-accent bg-accent text-white rounded-md text-xs"
              onClick={() => {
                request.resolve(true);
                useDialogStore.setState({ request: null });
              }}
            >
              {m.confirm}
            </button>
          </div>
        </>
      ) : request?.kind === 'prompt' ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            request.resolve(value);
            useDialogStore.setState({ request: null });
          }}
        >
          <input
            type="text"
            autoFocus
            value={value}
            className="w-full text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
            onChange={(e) => setValue(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="py-1.25 px-3 border border-border rounded-md text-xs hover:bg-hover"
              onClick={dismiss}
            >
              {m.cancel}
            </button>
            <button
              type="submit"
              className="py-1.25 px-3 border border-accent bg-accent text-white rounded-md text-xs"
            >
              {m.confirm}
            </button>
          </div>
        </form>
      ) : null}
    </Modal>
  );
}
