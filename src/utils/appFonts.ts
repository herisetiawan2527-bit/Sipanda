export type AppFontId = 'OPEN_SANS' | 'ROBOTO' | 'MONTSERRAT' | 'ARIAL';

export const APP_FONT_STORAGE_KEY = 'sipanda_app_font';
const LEGACY_DASHBOARD_FONT_KEY = 'sipanda_dashboard_font';

export const APP_FONTS: Record<
  AppFontId,
  { label: string; bodyStack: string; headingStack: string }
> = {
  OPEN_SANS: {
    label: 'Open Sans',
    bodyStack: "'Open Sans', Arial, sans-serif",
    headingStack: "'Open Sans', 'Montserrat', Arial, sans-serif",
  },
  ROBOTO: {
    label: 'Roboto',
    bodyStack: "'Roboto', Arial, sans-serif",
    headingStack: "'Roboto', Arial, sans-serif",
  },
  MONTSERRAT: {
    label: 'Montserrat',
    bodyStack: "'Montserrat', Arial, sans-serif",
    headingStack: "'Montserrat', Arial, sans-serif",
  },
  ARIAL: {
    label: 'Arial',
    bodyStack: 'Arial, Helvetica, sans-serif',
    headingStack: 'Arial, Helvetica, sans-serif',
  },
};

export function readSavedAppFont(): AppFontId {
  try {
    const saved = window.localStorage.getItem(APP_FONT_STORAGE_KEY) as AppFontId | null;
    if (saved && saved in APP_FONTS) return saved;
    const legacy = window.localStorage.getItem(LEGACY_DASHBOARD_FONT_KEY) as AppFontId | null;
    if (legacy && legacy in APP_FONTS) return legacy;
  } catch {
    // Ignore storage access errors
  }
  return 'OPEN_SANS';
}

export function saveAppFont(fontId: AppFontId): void {
  try {
    window.localStorage.setItem(APP_FONT_STORAGE_KEY, fontId);
  } catch {
    // Ignore storage access errors
  }
}

export function applyAppFontCssVars(fontId: AppFontId): void {
  const font = APP_FONTS[fontId] || APP_FONTS.OPEN_SANS;
  const root = document.documentElement;
  root.style.setProperty('--font-sans', font.bodyStack);
  root.style.setProperty('--font-display', font.headingStack);
  root.style.setProperty('--font-mono', font.bodyStack);
  document.body.style.fontFamily = font.bodyStack;
}
