import { useAppStore } from '../store/appStore';

export function createDocumentSync(commit: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  function cancel() {
    clearTimeout(timer);
    timer = undefined;
  }
  function flush() {
    if (timer === undefined) return;
    cancel();
    commit();
  }
  useAppStore.getState().registerEditorFlush(flush);
  window.addEventListener('beforeunload', flush);
  return {
    schedule() {
      useAppStore.getState().markDirty();
      clearTimeout(timer);
      timer = setTimeout(flush, 150);
    },
    cancel,
    destroy() {
      window.removeEventListener('beforeunload', flush);
      flush();
      useAppStore.getState().registerEditorFlush(null);
    },
  };
}
