import { MOCK_KINDS, type MockKind } from '../../shared/constants';

// 模擬面試上次選的類型（講解練習或完整模擬）和要不要逐字稿。
// 只是這台裝置的使用習慣，跟深色模式一樣放在 localStorage，不同步

const KIND_KEY = 'leetcode-coach:mock-kind';
const TRANSCRIPT_KEY = 'leetcode-coach:mock-transcript';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // 不能存（例如瀏覽器擋了儲存空間）就只影響這一次，下次照預設
  }
}

/** 上次選的類型；還沒選過是 null */
export function lastMockKind(): MockKind | null {
  const value = read(KIND_KEY);
  return MOCK_KINDS.find((kind) => kind === value) ?? null;
}

export function rememberMockKind(kind: MockKind): void {
  write(KIND_KEY, kind);
}

/** 上次有沒有勾「產生逐字稿」；預設不勾（聲音會送到瀏覽器的語音辨識服務） */
export function lastTranscriptChoice(): boolean {
  return read(TRANSCRIPT_KEY) === 'on';
}

export function rememberTranscriptChoice(on: boolean): void {
  write(TRANSCRIPT_KEY, on ? 'on' : 'off');
}
