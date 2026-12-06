import { describe, expect, it } from 'vitest';
import en from '../i18n/messages/en';
import zhTW from '../i18n/messages/zh-TW';
import { splitHint } from './hint';

describe('splitHint', () => {
  it('keeps the first Chinese sentence and folds the rest', () => {
    expect(splitHint('複習題不算在內。複習量多的時候，可以暫時設成 0。')).toEqual({
      lead: '複習題不算在內。',
      more: '複習量多的時候，可以暫時設成 0。',
    });
  });

  it('keeps the first English sentence, even after a closing parenthesis', () => {
    expect(splitHint('One pattern at a time, easy to hard (the NeetCode roadmap). Good for building the basics.')).toEqual({
      lead: 'One pattern at a time, easy to hard (the NeetCode roadmap).',
      more: 'Good for building the basics.',
    });
  });

  it('leaves a single sentence whole', () => {
    expect(splitHint('只出你選的那個題型的題目；做完了就回到路線圖。')).toEqual({ lead: '只出你選的那個題型的題目；做完了就回到路線圖。', more: '' });
    expect(splitHint('One after another in the order above, with nothing mixed in.')).toEqual({
      lead: 'One after another in the order above, with nothing mixed in.',
      more: '',
    });
  });

  it('does not split on a dot inside a word or number', () => {
    expect(splitHint('Use v0.1.2 here. Then go on.')).toEqual({ lead: 'Use v0.1.2 here.', more: 'Then go on.' });
  });

  // 設定頁的每一段說明：拆開後接回去就是原文，第一句不是空的
  it('splits every settings hint without losing text', () => {
    for (const m of [zhTW, en]) {
      const s = m.settings;
      const texts = [
        s.dailyNewHint,
        s.maxReviewsHint,
        s.difficultyCapHint,
        s.retentionHint,
        s.showPatternsHint,
        s.adaptiveDifficultyHint,
        s.skipPremiumHint(12),
        ...Object.values(s.newOrders).map((o) => o.detail),
        ...Object.values(s.newModes).map((o) => o.detail),
        ...Object.values(m.lists.descriptions),
      ];
      for (const text of texts) {
        const { lead, more } = splitHint(text);
        expect(lead.length).toBeGreaterThan(0);
        expect(`${lead}${more}`.replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
      }
    }
  });
});
