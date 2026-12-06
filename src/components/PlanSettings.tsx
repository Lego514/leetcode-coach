import { useState } from 'react';
import { STUDY_LISTS, type ListId } from '../data/lists';
import { getPattern, getPatterns, type PatternId } from '../data/patterns';
import { BUILTIN_PROBLEMS } from '../data/problems';
import { useI18n } from '../i18n';
import { NEW_ORDERS, newOrderOf } from '../lib/catalog';
import { NEW_PROBLEM_MODES } from '../lib/daily';
import { isDay } from '../lib/dates';
import { RETENTIONS } from '../lib/srs';
import { updateSettings } from '../store/actions';
import type { SettingsRecord } from '../store/db';
import { retentionOf } from '../store/progress';
import { Hint } from './Hint';
import { ChevronDownIcon, Sheet } from './ui';

const PREMIUM_IDS = new Set(BUILTIN_PROBLEMS.filter((p) => p.premium).map((p) => p.id));
const OPTION_STYLE = { flexDirection: 'row', gap: 10, alignItems: 'flex-start' } as const;
const RADIO_STYLE = { marginTop: 5, accentColor: 'var(--pen)' } as const;
const FIELDSET_STYLE = { border: 0, margin: 0, padding: 0 } as const;

/**
 * 設定頁的刷題計畫：大部分人只改清單、每天新題數和目標日期，放在上面；
 * 其他的收在「進階」裡，旁邊一行寫目前的設定，不用打開也知道是什麼
 */
export function PlanSettings({ settings, today }: { settings: SettingsRecord; today: string }) {
  const { t } = useI18n();
  const s = t.settings;
  const [advanced, setAdvanced] = useState(false);

  return (
    <Sheet title={s.planTitle} id="plan">
      <div className="sheet-body stack" style={{ gap: 20 }}>
        <fieldset style={FIELDSET_STYLE}>
          <legend className="field-label" style={{ marginBottom: 8 }}>
            {s.mainList}
          </legend>
          <div className="stack" style={{ gap: 8 }}>
            {STUDY_LISTS.map((list) => (
              <label key={list.id} className="rating-option" style={OPTION_STYLE}>
                <input
                  type="radio"
                  name="active-list"
                  style={RADIO_STYLE}
                  checked={settings.activeList === list.id}
                  onChange={() => void updateSettings({ activeList: list.id as ListId })}
                />
                <span>
                  <span className="rating-label">{t.lists.withCount(list.name, list.problemIds.length)}</span>
                  <Hint className="rating-detail hint-block" text={t.lists.descriptions[list.id]} />
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="form-grid">
          <label className="field">
            <span className="field-label">{s.dailyNew}</span>
            <input
              id="daily-new"
              className="input"
              type="number"
              inputMode="numeric"
              min={0}
              max={20}
              value={settings.dailyNew}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (Number.isFinite(n) && n >= 0 && n <= 20) void updateSettings({ dailyNew: n });
              }}
            />
            <Hint text={s.dailyNewHint} />
          </label>
          <TargetDateField value={settings.targetDate} today={today} />
        </div>

        <div className="settings-advanced">
          <button
            type="button"
            className="btn btn-small btn-quiet fold-toggle"
            aria-expanded={advanced}
            aria-controls="plan-advanced"
            onClick={() => setAdvanced((v) => !v)}
          >
            {s.advanced}
            <ChevronDownIcon />
          </button>
          <AdvancedSummary settings={settings} />
        </div>
        <div id="plan-advanced" className="stack fold-body" style={{ gap: 20 }} hidden={!advanced}>
          <AdvancedSettings settings={settings} />
        </div>
      </div>
    </Sheet>
  );
}

/** 「進階」旁邊的一行：新題的順序、怎麼挑、複習上限、記憶率，和打開了的開關 */
function AdvancedSummary({ settings }: { settings: SettingsRecord }) {
  const { t, locale } = useI18n();
  const sum = t.settings.summary;
  const mode = settings.newMode ?? 'mixed';
  const facts = [
    t.settings.newOrders[newOrderOf(settings)].label,
    mode === 'focus' ? sum.focus(getPattern(settings.focusPattern ?? 'arrays', locale).name) : sum.modes[mode],
    sum.reviews(settings.maxReviews),
    settings.maxMedium !== undefined && sum.medium(settings.maxMedium),
    settings.maxHard !== undefined && sum.hard(settings.maxHard),
    sum.retention(Math.round(retentionOf(settings) * 100)),
    settings.showPatterns && sum.patternsShown,
    settings.skipPremium && sum.premiumSkipped,
    settings.adaptiveDifficulty === false && sum.adaptiveOff,
  ].filter((fact): fact is string => typeof fact === 'string');
  return (
    <ul className="summary-facts" aria-label={sum.label}>
      {facts.map((fact) => (
        <li key={fact}>{fact}</li>
      ))}
    </ul>
  );
}

function AdvancedSettings({ settings }: { settings: SettingsRecord }) {
  const { t, locale } = useI18n();
  const s = t.settings;
  // 目前題單裡要 LeetCode Premium 的題數
  const premiumInList = (STUDY_LISTS.find((l) => l.id === settings.activeList)?.problemIds ?? []).filter((id) => PREMIUM_IDS.has(id)).length;

  return (
    <>
      {/* 新題的順序：照題型或 Grind 建議的順序（src/lib/catalog.ts 的 inNewOrder） */}
      <fieldset style={FIELDSET_STYLE}>
        <legend className="field-label" style={{ marginBottom: 8 }}>
          {s.newOrder}
        </legend>
        <div className="stack" style={{ gap: 8 }}>
          {NEW_ORDERS.map((order) => (
            <label key={order} className="rating-option" style={OPTION_STYLE}>
              <input
                type="radio"
                name="new-order"
                style={RADIO_STYLE}
                checked={newOrderOf(settings) === order}
                onChange={() => void updateSettings({ newOrder: order })}
              />
              <span>
                <span className="rating-label">{s.newOrders[order].label}</span>
                <Hint className="rating-detail hint-block" text={s.newOrders[order].detail} />
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* 每天的新題怎麼挑（src/lib/daily.ts） */}
      <fieldset style={FIELDSET_STYLE}>
        <legend className="field-label" style={{ marginBottom: 8 }}>
          {s.newMode}
        </legend>
        <div className="stack" style={{ gap: 8 }}>
          {NEW_PROBLEM_MODES.map((mode) => (
            <label key={mode} className="rating-option" style={OPTION_STYLE}>
              <input
                type="radio"
                name="new-mode"
                style={RADIO_STYLE}
                checked={(settings.newMode ?? 'mixed') === mode}
                onChange={() =>
                  void updateSettings(mode === 'focus' && !settings.focusPattern ? { newMode: mode, focusPattern: 'arrays' } : { newMode: mode })
                }
              />
              <span>
                <span className="rating-label">{s.newModes[mode].label}</span>
                <Hint className="rating-detail hint-block" text={s.newModes[mode].detail} />
              </span>
            </label>
          ))}
        </div>
        {settings.newMode === 'focus' && (
          <label className="field" style={{ marginTop: 12 }}>
            <span className="field-label">{s.focusPattern}</span>
            <select className="input" value={settings.focusPattern ?? 'arrays'} onChange={(e) => void updateSettings({ focusPattern: e.target.value as PatternId })}>
              {getPatterns(locale).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <CheckSetting label={s.showPatterns} hint={s.showPatternsHint} checked={settings.showPatterns ?? false} onChange={(v) => void updateSettings({ showPatterns: v })} />
        <CheckSetting
          label={s.skipPremium}
          hint={s.skipPremiumHint(premiumInList)}
          checked={settings.skipPremium ?? false}
          onChange={(v) => void updateSettings({ skipPremium: v })}
        />
        <CheckSetting
          label={s.adaptiveDifficulty}
          hint={s.adaptiveDifficultyHint}
          checked={settings.adaptiveDifficulty ?? true}
          onChange={(v) => void updateSettings({ adaptiveDifficulty: v })}
        />
      </fieldset>

      <div className="form-grid">
        {/* 每天最多複習幾題（src/lib/stats.ts 的 capDue）；空的是不限 */}
        <label className="field">
          <span className="field-label">{s.maxReviews}</span>
          <select
            className="input"
            value={settings.maxReviews ?? ''}
            onChange={(e) => void updateSettings({ maxReviews: e.target.value === '' ? undefined : Number(e.target.value) })}
          >
            <option value="">{s.noLimit}</option>
            {[5, 10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <Hint text={s.maxReviewsHint} />
        </label>
        {/* 每天最多幾題 Medium、Hard（src/lib/daily.ts）；空的是不限 */}
        {(['maxMedium', 'maxHard'] as const).map((key) => (
          <label key={key} className="field">
            <span className="field-label">{s[key]}</span>
            <select
              className="input"
              value={settings[key] ?? ''}
              onChange={(e) => void updateSettings({ [key]: e.target.value === '' ? undefined : Number(e.target.value) })}
            >
              <option value="">{s.noLimit}</option>
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <Hint text={s.difficultyCapHint} />
          </label>
        ))}
        <label className="field">
          <span className="field-label">{s.retention}</span>
          <select className="input" value={retentionOf(settings)} onChange={(e) => void updateSettings({ retention: Number(e.target.value) })}>
            {RETENTIONS.map((r) => (
              <option key={r} value={r}>
                {s.retentionOption(Math.round(r * 100), r === 0.9)}
              </option>
            ))}
          </select>
          <Hint text={s.retentionHint} />
        </label>
      </div>
    </>
  );
}

function CheckSetting({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <>
      <label className="check" style={{ marginTop: 12 }}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
      <Hint text={hint} />
    </>
  );
}

function TargetDateField({ value, today }: { value?: string; today: string }) {
  const { t, fmt } = useI18n();
  return (
    <div className="field">
      <label className="field-label" htmlFor="target-date">
        {t.settings.targetDate}
      </label>
      <div className="btn-row" style={{ flexWrap: 'nowrap' }}>
        <input
          id="target-date"
          className="input"
          type="date"
          min={today}
          value={value ?? ''}
          onChange={(e) => {
            const next = e.target.value;
            if (next === '' || isDay(next)) void updateSettings({ targetDate: next || undefined });
          }}
        />
        {value && (
          <button type="button" className="btn btn-quiet" onClick={() => void updateSettings({ targetDate: undefined })}>
            {t.common.clear}
          </button>
        )}
      </div>
      <span className="field-hint">{value ? t.settings.targetHint(fmt.day(value)) : t.settings.targetEmptyHint}</span>
    </div>
  );
}
