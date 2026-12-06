import { useEffect, useRef, type ReactNode } from 'react';
import type { Difficulty } from '../data/problems';
import { diffDays, type Day } from '../lib/dates';
import { stageOf, type StageInput } from '../lib/srs';
import { fadeOf } from '../lib/tree';
import { useI18n } from '../i18n';
import type { Messages } from '../i18n/messages/zh-TW';
import type { ProgressRecord } from '../store/db';

const DIFFICULTY_LABELS: Record<Difficulty, string> = { Easy: 'Easy', Medium: 'Medium', Hard: 'Hard' };

export function DifficultyTag({ difficulty }: { difficulty: Difficulty }) {
  return (
    <span className="difficulty" data-level={difficulty}>
      {DIFFICULTY_LABELS[difficulty]}
    </span>
  );
}

/** 方格的四格跟階段一一對應：學習中、複習中、記得住、已熟練（最深一格要講得清楚） */
const LEVELS = { new: 0, learning: 1, reviewing: 2, remembered: 3, mastered: 4 } as const;

export function masteryLevel(progress: StageInput | undefined | null): 0 | 1 | 2 | 3 | 4 {
  return LEVELS[stageOf(progress ?? undefined)];
}

/** 方格的說明：階段的名字；很久沒碰的題目加上幾天沒碰、可能忘了 */
export function stageLabel(t: Messages, progress: ProgressRecord | undefined | null, today: Day): string {
  const stage = t.stages[stageOf(progress ?? undefined)];
  const fade = fadeOf(progress ?? undefined, today);
  return progress && fade ? t.legend.fadeLabel(stage, diffDays(progress.lastReview, today), fade) : stage;
}

/**
 * 熟練度方格。顏色是曾經練到哪，不會因為很久沒碰就掉；
 * 給了 today，很久沒碰的題目右上角多一個橘點（空心有點忘了、實心可能忘了，門檻跟樹葉一樣）
 */
export function MasteryCell({ progress, label, today }: { progress: ProgressRecord | undefined | null; label?: string; today?: Day }) {
  const lapsed = progress?.lastRating === 'fail' || progress?.lastRating === 'solution';
  const fade = today ? fadeOf(progress ?? undefined, today) : 0;
  return (
    <span
      className="cell"
      data-level={masteryLevel(progress)}
      data-lapsed={lapsed}
      data-fade={fade || undefined}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
    />
  );
}

export function MasteryLegend() {
  const { t } = useI18n();
  return (
    <div className="legend" aria-label={t.legend.label}>
      <span className="legend-item">
        <span className="cell" data-level={0} aria-hidden /> {t.legend.notStarted}
      </span>
      {/* 每一格寫名字，不寫「越深越熟」：深色模式裡最熟的是最亮的 */}
      <span className="legend-item">
        <span className="cell" data-level={1} aria-hidden /> {t.stages.learning}
      </span>
      <span className="legend-item">
        <span className="cell" data-level={2} aria-hidden /> {t.stages.reviewing}
      </span>
      <span className="legend-item">
        <span className="cell" data-level={3} aria-hidden /> {t.stages.remembered}
      </span>
      <span className="legend-item">
        <span className="cell" data-level={4} aria-hidden /> {t.legend.mastered}
      </span>
      <span className="legend-item">
        <span className="cell" data-level={1} data-lapsed="true" aria-hidden /> {t.legend.lapsed}
      </span>
      <span className="legend-item">
        <span className="cell" data-level={3} data-fade={1} aria-hidden /> {t.legend.fading}
      </span>
      <span className="legend-item">
        <span className="cell" data-level={3} data-fade={2} aria-hidden /> {t.legend.faded}
      </span>
    </div>
  );
}

export function ExternalIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M9 3h4v4M13 3 7.5 8.5M11 9.5V13H3V5h3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 計時器的暫停／繼續：計時中顯示暫停（兩條直線），暫停時顯示播放（三角形），跟影音播放器一樣 */
export function PlayPauseIcon({ running }: { running: boolean }) {
  return (
    <svg className="play-pause-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      {running ? (
        <path d="M4 2.5h2.5v11H4zM9.5 2.5H12v11H9.5z" />
      ) : (
        <path d="M4.5 2.2v11.6a.6.6 0 0 0 .9.5l8.8-5.8a.6.6 0 0 0 0-1L5.4 1.7a.6.6 0 0 0-.9.5z" />
      )}
    </svg>
  );
}

/** 打勾：已經寫完、記下來（題目列的「已寫完」） */
export function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  );
}

/** 麥克風：開口講解（複習頁的「講一次」） */
export function MicIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <rect x="5.5" y="1.75" width="5" height="8" rx="2.5" />
      <path d="M3.25 7.5a4.75 4.75 0 0 0 9.5 0M8 12.25v2" />
    </svg>
  );
}

/** 往下的箭頭：可以展開的東西（「調整」「進階」、收起來的卡片），展開時用 CSS 轉成往上 */
export function ChevronDownIcon() {
  return (
    <svg className="chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

/** 圓圈裡的 i：說明的第二句以後收在這裡 */
export function InfoIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 7.25v4" />
      <circle cx="8" cy="4.9" r="0.4" fill="currentColor" />
    </svg>
  );
}

/** 再一次：繞一圈的箭頭（講解紀錄的「再講一次」） */
export function AgainIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M13 8a5 5 0 1 1-1.5-3.6" />
      <path d="M11.75 1.75v3h-3" />
    </svg>
  );
}

export function LeetCodeLink({
  slug,
  children = 'LeetCode',
  className = 'icon-link',
}: {
  slug: string;
  children?: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <a className={className} href={`https://leetcode.com/problems/${slug}/`} target="_blank" rel="noreferrer">
      {children}
      <ExternalIcon />
      <span className="visually-hidden">{t.common.opensInNewTab}</span>
    </a>
  );
}

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** 使用原生 <dialog>，Esc 關閉與焦點鎖定由瀏覽器處理 */
export function Dialog({ open, onClose, title, subtitle, children, footer }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="dialog-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <>
          <div className="dialog-head">
            <h2 className="dialog-title" id="dialog-title">
              {title}
            </h2>
            {subtitle && <p className="dialog-sub">{subtitle}</p>}
          </div>
          <div className="dialog-body">{children}</div>
          {footer && <div className="dialog-foot">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

/** 可以收起來的卡片：標題就是開關（WAI-ARIA 的 accordion），收起來時還看得到標題和說明 */
export interface SheetFold {
  open: boolean;
  onToggle: () => void;
}

export function Sheet({
  title,
  count,
  note,
  actions,
  children,
  id,
  fold,
}: {
  title: ReactNode;
  count?: number;
  note?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  id?: string;
  fold?: SheetFold;
}) {
  const heading = (
    <>
      {title}
      {count !== undefined && <span className="count">{count}</span>}
    </>
  );
  const bodyId = id && `${id}-body`;
  return (
    <section className="sheet" aria-labelledby={id} data-folded={fold && !fold.open ? '' : undefined}>
      <div className="sheet-head">
        <h2 className="sheet-title" id={id}>
          {fold ? (
            <button type="button" className="sheet-fold-toggle fold-toggle" aria-expanded={fold.open} aria-controls={bodyId} onClick={fold.onToggle}>
              {heading}
              <ChevronDownIcon />
            </button>
          ) : (
            heading
          )}
        </h2>
        {note && <p className="sheet-note">{note}</p>}
        {actions}
      </div>
      {/* 收起來時不畫內容：打開才掛上去，裡面要量大小的東西（熱度圖捲到最近幾週）才量得到 */}
      {fold ? (
        <div id={bodyId} className="fold-body" hidden={!fold.open}>
          {fold.open && children}
        </div>
      ) : (
        children
      )}
    </section>
  );
}

export function PageHead({ title, lede, children }: { title: ReactNode; lede?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <h1 className="page-title">{title}</h1>
      {lede && <p className="page-lede">{lede}</p>}
      {children}
    </header>
  );
}
