import { useState, type MouseEvent } from 'react';
import { useI18n } from '../i18n';
import { splitHint } from '../lib/hint';
import { InfoIcon } from './ui';

interface HintProps {
  text: string;
  /** 預設是 field-hint；選項卡片裡的說明用 rating-detail */
  className?: string;
}

/**
 * 一段說明只先放第一句，其他的收進 ⓘ：設定頁大部分人只看第一句就夠了。
 * 放在 <label> 裡也可以：按 ⓘ 不會勾到那個選項
 */
export function Hint({ text, className = 'field-hint' }: HintProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { lead, more } = splitHint(text);
  const toggle = (e: MouseEvent) => {
    // 在 <label> 裡時，不要讓點擊傳到選項上
    e.preventDefault();
    setOpen((v) => !v);
  };
  return (
    <span className={className}>
      {lead}
      {open && ` ${more}`}
      {more && (
        <button type="button" className="hint-more" aria-expanded={open} aria-label={t.common.moreInfo} title={t.common.moreInfo} onClick={toggle}>
          <InfoIcon />
        </button>
      )}
    </span>
  );
}
