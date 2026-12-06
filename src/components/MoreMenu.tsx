import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useI18n } from '../i18n';

function DotsIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <circle cx="3" cy="8" r="1.5" />
      <circle cx="8" cy="8" r="1.5" />
      <circle cx="13" cy="8" r="1.5" />
    </svg>
  );
}

/**
 * 「⋯」：不常用的動作收在這裡，畫面上只留一個主要的按鈕。
 * 按了在下面打開一排連結和按鈕（disclosure，不是 ARIA menu：用 Tab 一項一項走就好）；
 * 選了一項、按 Esc、點外面或 Tab 到外面就收起來。項目用 className="more-menu-item"
 */
export function MoreMenu({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // 選了一項就收起來。焦點先放回「⋯」：選項打開對話框時，關掉對話框焦點才回得來（收起來的選項看不到）
  function picked(e: MouseEvent<HTMLDivElement>) {
    if (!(e.target as HTMLElement).closest('a, button')) return;
    toggle.current?.focus();
    setOpen(false);
  }

  return (
    <div className="more-menu" ref={root}>
      <button
        ref={toggle}
        type="button"
        className="btn more-menu-toggle"
        aria-expanded={open}
        aria-controls={id}
        aria-label={t.common.moreActions}
        title={t.common.moreActions}
        onClick={() => setOpen((v) => !v)}
      >
        <DotsIcon />
      </button>
      <div id={id} className="more-menu-list" hidden={!open} onClick={picked}>
        {children}
      </div>
    </div>
  );
}
