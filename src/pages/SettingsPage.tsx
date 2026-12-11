import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useLocation } from 'react-router';
import { AccountSummary } from '../components/AccountSection';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { OwnAiSettings } from '../components/OwnAiSettings';
import { PlanSettings } from '../components/PlanSettings';
import { ReminderSettings } from '../components/ReminderSettings';
import { useToast } from '../components/toast';
import { Dialog, PageHead, Sheet } from '../components/ui';
import { useI18n } from '../i18n';
import { toDay } from '../lib/dates';
import { LANGUAGES } from '../lib/languages';
import { LOGO_URLS, LOGOS, useLogo } from '../lib/logo';
import { useTheme, type ThemeChoice } from '../lib/theme';
import { updateSettings } from '../store/actions';
import {
  BackupError,
  clearAllData,
  exportBackup,
  parseBackup,
  restoreBackup,
  type BackupErrorCode,
  type BackupFile,
} from '../store/backup';
import { useCloud } from '../store/cloud';
import { endDemo } from '../store/demo';
import { useSettings, useToday } from '../store/queries';

const THEMES: ThemeChoice[] = ['system', 'light', 'dark'];

export function SettingsPage() {
  const { t } = useI18n();
  const settings = useSettings();
  const day = useToday();
  const [theme, setTheme] = useTheme();
  const [logo, setLogo] = useLogo();
  useFocusFromLink();

  return (
    <div className="page">
      <PageHead title={t.settings.title} />
      <div className="stack">
        <AccountSummary />
        <PlanSettings settings={settings} today={day} />

        <ReminderSettings />

        <Sheet title={t.settings.appearanceTitle} id="appearance">
          <div className="sheet-body form-grid">
            <div className="field">
              <span className="field-label">{t.common.languageLabel}</span>
              <div style={{ alignSelf: 'flex-start' }}>
                <LanguageSwitch />
              </div>
            </div>
            <label className="field">
              <span className="field-label">{t.settings.codeLanguage}</span>
              <select
                className="select"
                value={settings.language}
                onChange={(e) => void updateSettings({ language: e.target.value })}
              >
                {LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="field">
              <span className="field-label" id="theme-label">
                {t.settings.theme}
              </span>
              <div className="segmented" role="group" aria-labelledby="theme-label" style={{ alignSelf: 'flex-start' }}>
                {THEMES.map((id) => (
                  <button key={id} type="button" aria-pressed={theme === id} onClick={() => setTheme(id)}>
                    {t.settings.themes[id]}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <span className="field-label" id="logo-label">
                {t.settings.logo}
              </span>
              <div className="logo-choices" role="group" aria-labelledby="logo-label">
                {LOGOS.map((id) => (
                  <button key={id} type="button" className="logo-choice" aria-pressed={logo === id} onClick={() => setLogo(id)}>
                    <img src={LOGO_URLS[id]} alt="" />
                    {t.settings.logos[id]}
                  </button>
                ))}
              </div>
              <span className="field-hint">{t.settings.logoHint}</span>
            </div>
          </div>
        </Sheet>

        {/* 自己的 AI 金鑰大部分人用不到，放在外觀後面 */}
        <OwnAiSettings />

        <BackupSection />
      </div>
    </div>
  );
}

/**
 * 從別頁連過來（今天頁的「更改目標日期」連到 /settings#target-date、歡迎卡連到 #plan）：
 * 路由已經捲到那裡（ScrollRestoration），這裡再把游標放進那個欄位，直接就能改。
 * 連到一張卡片的標題時，放在那張卡片目前選的選項上
 */
function useFocusFromLink() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    const section = target?.closest('section');
    const field = target?.matches('input, select, textarea')
      ? target
      : (section?.querySelector<HTMLElement>('input:checked') ?? section?.querySelector<HTMLElement>('input, select'));
    field?.focus({ preventScroll: true });
  }, [hash]);
}

function BackupSection() {
  const { t, fmt } = useI18n();
  const toast = useToast();
  const signedIn = useCloud().account.kind === 'signed-in';
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<BackupFile | null>(null);
  const [importError, setImportError] = useState<BackupErrorCode | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  async function download() {
    const data = await exportBackup();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leetcode-coach-${toDay(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast(t.settings.exported);
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    setImportError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setPending(parseBackup(await file.text()));
    } catch (err) {
      if (err instanceof BackupError) setImportError(err.code);
      else throw err;
    }
  }

  async function confirmImport() {
    if (!pending) return;
    await restoreBackup(pending);
    endDemo();
    setPending(null);
    toast(t.settings.imported);
  }

  async function clear() {
    await clearAllData();
    endDemo();
    setConfirmClear(false);
    toast(t.settings.cleared);
  }

  return (
    <Sheet title={t.settings.backupTitle} id="backup">
      <div className="sheet-body stack" style={{ gap: 16 }}>
        <p className="sheet-note">
          {signedIn ? t.settings.backupSynced : t.settings.backupLocal}
        </p>
        {importError && (
          <p className="form-error" role="alert">
            {t.errors.backup[importError]}
          </p>
        )}
        <div className="btn-row">
          <button className="btn" onClick={() => void download()}>
            {t.settings.export}
          </button>
          <button className="btn" onClick={() => fileInput.current?.click()}>
            {t.settings.import}
          </button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => void onFile(e)} />
          <button className="btn btn-danger" onClick={() => setConfirmClear(true)}>
            {t.settings.clearAll}
          </button>
        </div>
      </div>

      <Dialog
        open={pending !== null}
        onClose={() => setPending(null)}
        title={t.settings.importTitle}
        subtitle={pending ? t.settings.importTime(fmt.dateTime(pending.exportedAt)) : undefined}
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setPending(null)}>
              {t.common.cancel}
            </button>
            <button className="btn btn-primary" onClick={() => void confirmImport()}>
              {t.settings.importReplace}
            </button>
          </>
        }
      >
        <p>{t.settings.importBody(signedIn, pending?.data.progress.length ?? 0, pending?.data.attempts.length ?? 0)}</p>
      </Dialog>

      <Dialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title={t.settings.clearTitle}
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setConfirmClear(false)}>
              {t.common.cancel}
            </button>
            <button className="btn btn-danger" onClick={() => void clear()}>
              {t.settings.clearAll}
            </button>
          </>
        }
      >
        <p>{t.settings.clearBody(signedIn)}</p>
      </Dialog>
    </Sheet>
  );
}
