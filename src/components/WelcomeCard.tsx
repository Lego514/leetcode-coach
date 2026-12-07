import { Link } from 'react-router';
import type { Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { bold, rich } from '../i18n/rich';
import { PlayPauseIcon, Sheet } from './ui';

interface WelcomeCardProps {
  listName: string;
  dailyNew: number;
  /** 今天的第一題新題；清單做完了就沒有 */
  first: Problem | undefined;
  /** 已經標記了幾題以前刷過的（還沒真的練過） */
  marked: number;
  /** 還沒登入、也沒有自己的紀錄時，可以先載入示範資料 */
  canTryDemo: boolean;
  onTryDemo: () => void;
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m6 3.5 4.5 4.5L6 12.5" />
    </svg>
  );
}

/**
 * 第一次打開今天頁：三個步驟一眼看完，每一步旁邊就是要按的按鈕——
 * 確認清單和題數、標記以前刷過還記得的題、計時做第一題
 */
export function WelcomeCard({ listName, dailyNew, first, marked, canTryDemo, onTryDemo }: WelcomeCardProps) {
  const { t } = useI18n();
  const w = t.today;
  return (
    <Sheet title={w.welcomeTitle} id="welcome">
      <ol className="welcome-steps" aria-label={w.welcomeSteps}>
        <li>
          <p>{rich(w.welcomePlan(listName, dailyNew), { b: bold })}</p>
          <Link className="btn btn-small" to="/settings#plan" aria-label={w.welcomeChangeLabel}>
            {w.welcomeChange}
          </Link>
        </li>
        <li data-done={marked > 0 || undefined}>
          {/* 標記好了：寫幾題，還可以再標記；標完回到這裡做第一題 */}
          {marked > 0 ? (
            <p>{w.welcomeMarked(marked)}</p>
          ) : (
            <div>
              <p>{w.welcomeMark}</p>
              <p className="field-hint">{w.welcomeMarkHint}</p>
            </div>
          )}
          <Link className="btn btn-small" to="/problems?mark=1&from=today">
            {w.welcomeMarkButton}
            <ChevronIcon />
          </Link>
        </li>
        {first && (
          <li>
            <p>{w.welcomeFirst(first.id, first.title)}</p>
            <Link className="btn btn-small btn-primary" to={`/practice/${first.id}`}>
              <PlayPauseIcon running={false} />
              {t.common.startTimed}
            </Link>
          </li>
        )}
      </ol>
      {/* 還沒登入時可以先看示範資料（例如看履歷的面試官，不用自己刷題就看得到所有功能） */}
      {canTryDemo && (
        <div className="welcome-demo">
          <button type="button" className="btn btn-small" onClick={onTryDemo}>
            {t.demo.load}
          </button>
          <p className="field-hint">{t.demo.loadHint}</p>
        </div>
      )}
    </Sheet>
  );
}
