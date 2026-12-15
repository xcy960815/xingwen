import type { ThemeName } from './types';

export const themeColors: Record<ThemeName, { bg: string; accent: string }> = {
  github: { bg: '#ffffff', accent: '#0969da' },
  night: { bg: '#282c34', accent: '#61afef' },
  newsprint: { bg: '#f3f2ee', accent: '#9a3412' },
  gothic: { bg: '#fcfcfc', accent: '#2f6f8f' },
  pixyll: { bg: '#ffffff', accent: '#1a60c6' },
  whitey: { bg: '#fafaf8', accent: '#4a6fa5' },
};
