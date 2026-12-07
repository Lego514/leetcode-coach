import { useEffect, useState, type RefObject } from 'react';

/**
 * 元素現在在不在畫面上（有一部分看得到就算）。
 * 練習頁用來決定底部工具列要不要也寫時間：上面的大計時器看得到時就不重複寫。
 * 不支援 IntersectionObserver 的瀏覽器當作看不到，工具列照舊寫時間
 */
export function useInView(ref: RefObject<Element | null>, enabled = true): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting ?? false));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return enabled && inView;
}
