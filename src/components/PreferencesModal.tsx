import { useState } from 'react';
import { getMessages } from '../i18n';
import { useAppStore } from '../store/appStore';
import type { ImageInsertAction, ThemeName } from '../types';
import { Modal } from './ui/Dialog';
import { Select } from './ui/Select';
import { Slider } from './ui/Slider';
import { Switch } from './ui/Switch';

const IMAGE_ACTIONS: readonly ImageInsertAction[] = [
  'none',
  'copy-current',
  'copy-assets',
  'copy-filename-assets',
  'copy-custom',
];

const THEME_CARDS: { id: ThemeName; bg: string; accent: string }[] = [
  { id: 'github', bg: '#ffffff', accent: '#0969da' },
  { id: 'night', bg: '#282c34', accent: '#61afef' },
  { id: 'newsprint', bg: '#f3f2ee', accent: '#9a3412' },
  { id: 'gothic', bg: '#fcfcfc', accent: '#2f6f8f' },
  { id: 'pixyll', bg: '#ffffff', accent: '#1a60c6' },
  { id: 'whitey', bg: '#fafaf8', accent: '#4a6fa5' },
];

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
  const themeNames: Record<ThemeName, string> = {
    github: m.themeGithub,
    night: m.themeNight,
    newsprint: m.themeNewsprint,
    gothic: m.themeGothic,
    pixyll: m.themePixyll,
    whitey: m.themeWhitey,
  };

  return (
    <Modal
      open={preferencesOpen}
      onOpenChange={setPreferencesOpen}
      title={m.preferences}
      visuallyHiddenTitle
      contentClassName="flex w-185 max-w-[calc(100vw-48px)] h-130 max-h-[calc(100vh-72px)] overflow-hidden"
    >
      <nav className="flex flex-col gap-0.5 w-37 shrink-0 py-3 px-2 bg-sidebar border-r border-border">
        <button
          type="button"
          className={`py-1.75 px-2.5 rounded-md text-[13px] text-left${section === 'general' ? ' bg-active-bg text-accent' : ' text-muted hover:bg-hover hover:text-fg'}`}
          onClick={() => setSection('general')}
        >
          {m.prefsGeneral}
        </button>
        <button
          type="button"
          className={`py-1.75 px-2.5 rounded-md text-[13px] text-left${section === 'appearance' ? ' bg-active-bg text-accent' : ' text-muted hover:bg-hover hover:text-fg'}`}
          onClick={() => setSection('appearance')}
        >
          {m.prefsAppearance}
        </button>
        <button
          type="button"
          className={`py-1.75 px-2.5 rounded-md text-[13px] text-left${section === 'editor' ? ' bg-active-bg text-accent' : ' text-muted hover:bg-hover hover:text-fg'}`}
          onClick={() => setSection('editor')}
        >
          {m.prefsEditor}
        </button>
        <button
          type="button"
          className={`py-1.75 px-2.5 rounded-md text-[13px] text-left${section === 'image' ? ' bg-active-bg text-accent' : ' text-muted hover:bg-hover hover:text-fg'}`}
          onClick={() => setSection('image')}
        >
          {m.prefsImage}
        </button>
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
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.autoSave}</span>
              <Switch
                checked={preferences.autoSave}
                onCheckedChange={(checked) => updatePreferences({ autoSave: checked })}
              />
            </div>
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.autoReload}</span>
              <Switch
                checked={preferences.autoReload}
                onCheckedChange={(checked) => updatePreferences({ autoReload: checked })}
              />
            </div>
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.checkUpdatesOnStartup}</span>
              <Switch
                checked={preferences.checkUpdatesOnStartup}
                onCheckedChange={(checked) => updatePreferences({ checkUpdatesOnStartup: checked })}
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
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.followSystemTheme}</span>
              <Switch
                checked={preferences.followSystemTheme}
                onCheckedChange={(checked) => updatePreferences({ followSystemTheme: checked })}
              />
            </div>
            {preferences.followSystemTheme ? (
              <>
                <div className="flex items-center justify-between gap-4 text-[13px]">
                  <span>{m.lightTheme}</span>
                  <Select
                    triggerClassName="min-w-45"
                    value={preferences.lightTheme}
                    onValueChange={(value) => {
                      const next = THEME_CARDS.find((card) => card.id === value)?.id;
                      if (next) updatePreferences({ lightTheme: next });
                    }}
                    options={THEME_CARDS.map((card) => ({
                      value: card.id,
                      label: themeNames[card.id],
                    }))}
                  />
                </div>
                <div className="flex items-center justify-between gap-4 text-[13px]">
                  <span>{m.darkTheme}</span>
                  <Select
                    triggerClassName="min-w-45"
                    value={preferences.darkTheme}
                    onValueChange={(value) => {
                      const next = THEME_CARDS.find((card) => card.id === value)?.id;
                      if (next) updatePreferences({ darkTheme: next });
                    }}
                    options={THEME_CARDS.map((card) => ({
                      value: card.id,
                      label: themeNames[card.id],
                    }))}
                  />
                </div>
              </>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {THEME_CARDS.map((card) => (
                  <button
                    type="button"
                    key={card.id}
                    className={`flex flex-col gap-2 p-2 border rounded-lg text-left text-xs text-fg${theme === card.id ? ' border-accent bg-active-bg' : ' border-border hover:bg-hover'}`}
                    onClick={() => setTheme(card.id)}
                  >
                    <span
                      className="block h-10 rounded-[5px] border border-border"
                      style={{ background: card.bg, boxShadow: `inset 0 -4px 0 ${card.accent}` }}
                    />
                    {themeNames[card.id]}
                  </button>
                ))}
              </div>
            )}
            <label className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.fontSize}</span>
              <span className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="py-1 px-2.5 border border-border rounded-md text-xs text-muted hover:text-fg hover:bg-hover aria-pressed:text-accent aria-pressed:border-accent aria-pressed:bg-active-bg"
                  aria-pressed={preferences.fontSize === 0}
                  onClick={() => updatePreferences({ fontSize: 0 })}
                >
                  {m.fontSizeThemeDefault}
                </button>
                <button
                  type="button"
                  className="py-1 px-2.5 border border-border rounded-md text-xs text-muted hover:text-fg hover:bg-hover aria-pressed:text-accent aria-pressed:border-accent aria-pressed:bg-active-bg"
                  aria-pressed={preferences.fontSize !== 0}
                  onClick={() =>
                    updatePreferences({
                      fontSize: preferences.fontSize === 0 ? 16 : preferences.fontSize,
                    })
                  }
                >
                  {m.fontSizeCustom}
                </button>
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
                <button
                  type="button"
                  className="py-1 px-2.5 border border-border rounded-md text-xs text-muted hover:text-fg hover:bg-hover aria-pressed:text-accent aria-pressed:border-accent aria-pressed:bg-active-bg"
                  aria-pressed={editorMode === 'wysiwyg'}
                  onClick={() => setEditorMode('wysiwyg')}
                >
                  {m.wysiwygMode}
                </button>
                <button
                  type="button"
                  className="py-1 px-2.5 border border-border rounded-md text-xs text-muted hover:text-fg hover:bg-hover aria-pressed:text-accent aria-pressed:border-accent aria-pressed:bg-active-bg"
                  aria-pressed={editorMode === 'source'}
                  onClick={() => setEditorMode('source')}
                >
                  {m.sourceCodeMode}
                </button>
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
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.imageUseRelativePath}</span>
              <Switch
                checked={preferences.imageUseRelativePath}
                onCheckedChange={(checked) => updatePreferences({ imageUseRelativePath: checked })}
              />
            </div>
            <div className="flex items-center justify-between gap-4 text-[13px]">
              <span>{m.imageAddDotSlash}</span>
              <Switch
                checked={preferences.imageAddDotSlash}
                onCheckedChange={(checked) => updatePreferences({ imageAddDotSlash: checked })}
              />
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
