import { useState } from 'react';
import { getMessages } from '../i18n';
import { useAppStore } from '../store/appStore';
import { THEMES, IMAGE_ACTIONS, UPDATE_CHECK_INTERVAL_OPTIONS } from '../types';
import { themeColors } from '../themes';
import { Modal } from './ui/Dialog';
import { Select } from './ui/Select';
import { Slider } from './ui/Slider';
import { Switch } from './ui/Switch';

export function PreferencesModal() {
  const preferencesOpen = useAppStore((state) => state.preferencesOpen);
  const setPreferencesOpen = useAppStore((state) => state.setPreferencesOpen);
  const preferences = useAppStore((state) => state.preferences);
  const updatePreferences = useAppStore((state) => state.updatePreferences);
  const locale = useAppStore((state) => state.locale);
  const setLocale = useAppStore((state) => state.setLocale);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const editorMode = useAppStore((state) => state.editorMode);
  const setEditorMode = useAppStore((state) => state.setEditorMode);
  const focusMode = useAppStore((state) => state.focusMode);
  const toggleFocusMode = useAppStore((state) => state.toggleFocusMode);
  const typewriterMode = useAppStore((state) => state.typewriterMode);
  const toggleTypewriterMode = useAppStore((state) => state.toggleTypewriterMode);
  const updateChecking = useAppStore((state) => state.updateChecking);
  const checkForUpdates = useAppStore((state) => state.checkForUpdates);
  const m = getMessages(locale);
  const [section, setSection] = useState<'general' | 'appearance' | 'editor' | 'image'>('general');
  const themeOptions = THEMES.map((value) => ({ value, label: m.themes[value] }));
  const toggle = (
    key:
      | 'autoSave'
      | 'autoReload'
      | 'checkUpdatesOnStartup'
      | 'followSystemTheme'
      | 'imageUseRelativePath'
      | 'imageAddDotSlash',
  ) => (
    <div className="flex items-center justify-between gap-4 text-[13px]">
      <span>{m[key]}</span>
      <Switch
        checked={preferences[key]}
        onCheckedChange={(checked) => updatePreferences({ [key]: checked })}
      />
    </div>
  );
  const choice = (label: string, selected: boolean, onClick: () => void) => (
    <button
      type="button"
      className="py-1 px-2.5 border border-border rounded-md text-xs text-muted hover:text-fg hover:bg-hover aria-pressed:text-accent aria-pressed:border-accent aria-pressed:bg-active-bg"
      aria-pressed={selected}
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <Modal
      open={preferencesOpen}
      onOpenChange={setPreferencesOpen}
      title={m.preferences}
      visuallyHiddenTitle
      contentClassName="flex w-185 max-w-[calc(100vw-48px)] h-130 max-h-[calc(100vh-72px)] overflow-hidden"
    >
      <nav className="flex flex-col gap-0.5 w-37 shrink-0 py-3 px-2 bg-sidebar border-r border-border">
        {(
          [
            ['general', m.prefsGeneral],
            ['appearance', m.prefsAppearance],
            ['editor', m.prefsEditor],
            ['image', m.prefsImage],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`py-1.75 px-2.5 rounded-md text-[13px] text-left${section === id ? ' bg-active-bg text-accent' : ' text-muted hover:bg-hover hover:text-fg'}`}
            onClick={() => setSection(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="flex-1 min-w-0 overflow-y-auto pt-4.5 px-5.5 pb-6 flex flex-col gap-3">
        {section === 'general' ? (
          <>
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.prefsLanguage}</span>
              <Select
                triggerClassName="min-w-45"
                value={locale}
                onValueChange={(value) => setLocale(value === 'en' ? 'en' : 'zh-CN')}
                options={[
                  { value: 'zh-CN', label: m.langZhCN },
                  { value: 'en', label: m.langEn },
                ]}
              />
            </div>
            {toggle('autoSave')}
            {toggle('autoReload')}
            {toggle('checkUpdatesOnStartup')}
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.updateCheckInterval}</span>
              <Select
                triggerClassName="min-w-45"
                value={String(preferences.updateCheckIntervalHours)}
                onValueChange={(value) =>
                  updatePreferences({ updateCheckIntervalHours: Number(value) })
                }
                options={UPDATE_CHECK_INTERVAL_OPTIONS.map((hours) => ({
                  value: String(hours),
                  label: hours === 0 ? m.updateCheckIntervalOff : m.updateCheckEveryHours(hours),
                }))}
                ariaLabel={m.updateCheckInterval}
              />
            </div>
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.checkForUpdates}</span>
              <button
                type="button"
                className="py-1.25 px-3 border border-border rounded-md text-xs whitespace-nowrap hover:enabled:bg-hover disabled:opacity-50 disabled:cursor-default"
                disabled={updateChecking}
                onClick={() => void checkForUpdates({ silent: false })}
              >
                {updateChecking ? m.checkingUpdates : m.checkForUpdates}
              </button>
            </div>
          </>
        ) : null}
        {section === 'appearance' ? (
          <>
            {toggle('followSystemTheme')}
            {preferences.followSystemTheme ? (
              (['lightTheme', 'darkTheme'] as const).map((key) => (
                <div key={key} className="flex items-center justify-between gap-4 text-[13px]">
                  <span>{m[key]}</span>
                  <Select
                    triggerClassName="min-w-45"
                    value={preferences[key]}
                    options={themeOptions}
                    onValueChange={(value) => {
                      const next = THEMES.find((theme) => theme === value);
                      if (next) updatePreferences({ [key]: next });
                    }}
                  />
                </div>
              ))
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {THEMES.map((id) => (
                  <button
                    type="button"
                    key={id}
                    className={`flex flex-col gap-2 p-2 border rounded-lg text-left text-xs text-fg${theme === id ? ' border-accent bg-active-bg' : ' border-border hover:bg-hover'}`}
                    onClick={() => setTheme(id)}
                  >
                    <span
                      className="block h-10 rounded-[5px] border border-border"
                      style={{
                        background: themeColors[id].bg,
                        boxShadow: `inset 0 -4px 0 ${themeColors[id].accent}`,
                      }}
                    />
                    {m.themes[id]}
                  </button>
                ))}
              </div>
            )}
            <label className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.fontSize}</span>
              <span className="flex items-center gap-1.5">
                {choice(m.fontSizeThemeDefault, preferences.fontSize === 0, () =>
                  updatePreferences({ fontSize: 0 }),
                )}
                {choice(m.fontSizeCustom, preferences.fontSize !== 0, () =>
                  updatePreferences({ fontSize: preferences.fontSize || 16 }),
                )}
              </span>
            </label>
            {preferences.fontSize !== 0 ? (
              <label className="flex items-center justify-between gap-4 text-[13px]">
                <Slider
                  className="flex-1 min-w-0"
                  min={12}
                  max={24}
                  value={preferences.fontSize}
                  onValueChange={(value) => updatePreferences({ fontSize: value })}
                />
                <span>{`${preferences.fontSize}px`}</span>
              </label>
            ) : null}
            <label className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.editorMaxWidth}</span>
              <span className="flex items-center gap-1.5">
                <Slider
                  className="w-40"
                  min={680}
                  max={1200}
                  value={preferences.editorMaxWidth}
                  onValueChange={(value) => updatePreferences({ editorMaxWidth: value })}
                />
                <span>{`${preferences.editorMaxWidth}px`}</span>
              </span>
            </label>
          </>
        ) : null}
        {section === 'editor' ? (
          <>
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.focusMode}</span>
              <Switch checked={focusMode} onCheckedChange={toggleFocusMode} />
            </div>
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.typewriterMode}</span>
              <Switch checked={typewriterMode} onCheckedChange={toggleTypewriterMode} />
            </div>
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.prefsEditorMode}</span>
              <span className="flex items-center gap-1.5">
                {choice(m.wysiwygMode, editorMode === 'wysiwyg', () => setEditorMode('wysiwyg'))}
                {choice(m.sourceCodeMode, editorMode === 'source', () => setEditorMode('source'))}
              </span>
            </div>
          </>
        ) : null}
        {section === 'image' ? (
          <>
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.imageInsertAction}</span>
              <Select
                triggerClassName="min-w-45"
                value={preferences.imageInsertAction}
                onValueChange={(value) => {
                  const next = IMAGE_ACTIONS.find((action) => action === value);
                  if (next) updatePreferences({ imageInsertAction: next });
                }}
                options={[
                  { value: 'none', label: m.imageInsertNone },
                  { value: 'copy-current', label: m.imageInsertCopyCurrent },
                  { value: 'copy-assets', label: m.imageInsertCopyAssets },
                  { value: 'copy-filename-assets', label: m.imageInsertCopyFilenameAssets },
                  { value: 'copy-custom', label: m.imageInsertCopyCustom },
                ]}
              />
            </div>
            {preferences.imageInsertAction === 'copy-custom' ? (
              <>
                <label className="flex items-center justify-between gap-4 text-[13px]">
                  <span>{m.imageCustomFolder}</span>
                  <input
                    className="flex-1 min-w-0 text-[13px] text-fg bg-bg border border-border rounded-md py-1.25 px-2 outline-none focus:border-accent"
                    value={preferences.imageCustomFolder}
                    onChange={(e) => updatePreferences({ imageCustomFolder: e.target.value })}
                  />
                </label>
                <p className="m-0 text-xs/normal text-muted">{m.imageCustomFolderHint}</p>
              </>
            ) : null}
            {toggle('imageUseRelativePath')}
            {toggle('imageAddDotSlash')}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
