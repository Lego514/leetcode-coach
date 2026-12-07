import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

interface ToastLine {
  key: number;
  message: string;
  tone?: ToastTone;
  /** 訊息左邊的小圖（例如征服時的果實） */
  art?: ReactNode;
}

interface ToastItem {
  id: number;
  lines: ToastLine[];
  /** 最後一行加進來的時間（Date.now()） */
  last: number;
}

/** win：征服一題、題型升級這類值得慶祝的事，顯示久一點、比較醒目 */
export type ToastTone = 'win';

/** 同一個動作接連出來的訊息（已儲存、征服、樹長大、收集到頭飾）在這段時間內合成一張，不疊成一排 */
const MERGE_MS = 1500;
/** 一張最多幾行：慶祝排前面，太多就留最前面的幾行 */
const MAX_LINES = 4;
const PLAIN_MS = 3600;
const WIN_MS = 6000;
/** 換頁時收掉比這更早出現的訊息；存好就換頁的那一則（剛出現）留著 */
const STALE_MS = 1000;

type Show = (message: string, tone?: ToastTone, art?: ReactNode) => void;

const ToastContext = createContext<Show>(() => {});
const DismissContext = createContext<() => void>(() => {});

let nextKey = 1;

/** 慶祝的行排前面（照出現的順序），一般的訊息放後面 */
function ordered(lines: readonly ToastLine[]): ToastLine[] {
  const wins = lines.filter((l) => l.tone === 'win');
  const plain = lines.filter((l) => l.tone !== 'win');
  return [...wins, ...plain].slice(0, MAX_LINES);
}

/**
 * 畫面上一次只有一張提示：接連出來的合成一張，新的動作換掉舊的；換頁時收掉舊的（useDismissStaleToast）。
 * 手機上放在畫面上方、點得穿，不會擋住下面的按鈕（styles.css 的 .toast-region）
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ToastItem | null>(null);
  const current = useRef<ToastItem | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const set = useCallback((next: ToastItem | null) => {
    current.current = next;
    setItem(next);
  }, []);

  const show = useCallback<Show>(
    (message, tone, art) => {
      const now = Date.now();
      const line: ToastLine = { key: nextKey++, message, tone, art };
      const prev = current.current;
      const merge = prev !== null && now - prev.last < MERGE_MS;
      const next: ToastItem = merge ? { id: prev.id, lines: ordered([...prev.lines, line]), last: now } : { id: line.key, lines: [line], last: now };
      set(next);
      window.clearTimeout(timer.current);
      const duration = next.lines.some((l) => l.tone === 'win') ? WIN_MS : PLAIN_MS;
      timer.current = window.setTimeout(() => set(null), duration);
    },
    [set],
  );

  const dismissStale = useCallback(() => {
    const prev = current.current;
    if (!prev || Date.now() - prev.last < STALE_MS) return;
    window.clearTimeout(timer.current);
    set(null);
  }, [set]);

  const value = useMemo(() => show, [show]);
  const win = item?.lines.some((l) => l.tone === 'win') ?? false;

  return (
    <ToastContext.Provider value={value}>
      <DismissContext.Provider value={dismissStale}>
        {children}
        <div className="toast-region" role="status" aria-live="polite">
          {item && (
            <div key={item.id} className={['toast', win && 'toast-win'].filter(Boolean).join(' ')}>
              {item.lines.map((l) => (
                <div key={l.key} className={['toast-line', l.art && 'toast-with-art', win && l.tone !== 'win' && 'toast-sub'].filter(Boolean).join(' ')}>
                  {l.art}
                  <span>{l.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </DismissContext.Provider>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

/** 換頁時呼叫：上一頁留下來的提示收掉 */
export function useDismissStaleToast() {
  return useContext(DismissContext);
}
