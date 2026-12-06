import { afterEach, describe, expect, it, vi } from 'vitest';
import { lastMockKind, lastTranscriptChoice, rememberMockKind, rememberTranscriptChoice } from './mockPrefs';

/** 假的 localStorage；測試環境是 Node，沒有 */
function fakeStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
  return data;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mock interview preferences', () => {
  it('remembers the last session type, and has none before the first choice', () => {
    fakeStorage();
    expect(lastMockKind()).toBeNull();
    rememberMockKind('explain');
    expect(lastMockKind()).toBe('explain');
    rememberMockKind('full');
    expect(lastMockKind()).toBe('full');
  });

  it('ignores a stored value that isn’t a session type', () => {
    const data = fakeStorage();
    data.set('leetcode-coach:mock-kind', 'something');
    expect(lastMockKind()).toBeNull();
  });

  it('keeps transcripts off until they are turned on, and remembers turning them off again', () => {
    fakeStorage();
    expect(lastTranscriptChoice()).toBe(false);
    rememberTranscriptChoice(true);
    expect(lastTranscriptChoice()).toBe(true);
    rememberTranscriptChoice(false);
    expect(lastTranscriptChoice()).toBe(false);
  });

  it('falls back to the defaults when storage can’t be used', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => rememberMockKind('explain')).not.toThrow();
    expect(lastMockKind()).toBeNull();
    expect(lastTranscriptChoice()).toBe(false);
  });
});
