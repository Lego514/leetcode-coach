import { afterEach, describe, expect, it } from 'vitest';
import { EXPLANATION_PROMPT } from '../../shared/ai';
import type {
  AiOpenTo,
  AiStatus,
  BehavioralFeedback,
  BehavioralFeedbackRequest,
  BehavioralFeedbackResponse,
  ExplanationFeedback,
  FeedbackRequest,
  FeedbackResponse,
  FollowUpGrade,
  FollowUpGradeResponse,
  FollowUpQuestion,
  FollowUpQuestionsResponse,
} from '../../shared/protocol';
import {
  buildBehavioralMessage,
  buildGradeMessage,
  buildUserMessage,
  FeedbackError,
  normalizeBehavioralFeedback,
  normalizeFeedback,
  normalizeFollowUpQuestions,
  normalizeGrade,
  type BehavioralFeedbackGenerator,
  type FeedbackGenerator,
  type FollowUpGenerator,
} from '../src/ai/feedback';
import { aiUsage } from '../src/db/schema';
import { startTestServer, TestClient, type TestServer } from './helpers';

const request: FeedbackRequest = {
  problem: { id: 1, title: 'Two Sum', difficulty: 'Easy', pattern: 'Arrays & Hashing' },
  transcript: 'I use a hash map from value to index and look up the complement as I go.',
  seconds: 95,
  language: 'zh-TW',
};

const feedback: ExplanationFeedback = {
  summary: '思路清楚，但少了例子。',
  points: [
    { id: 'insight', score: 2, comment: '有說明補數。' },
    { id: 'structure', score: 2, comment: '有說明 hash map。' },
    { id: 'walkthrough', score: 0, comment: '沒有走過例子。' },
    { id: 'complexity', score: 0, comment: '沒有提到複雜度。' },
    { id: 'edge', score: 0, comment: '沒有提到邊界情況。' },
  ],
  strengths: ['一開始就講出關鍵觀察'],
  improvements: [{ quote: 'as I go', suggestion: '改成 while iterating once through the array' }],
  improvedScript: 'The key insight is ...',
};

let server: TestServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function signedIn(ai?: { generate: FeedbackGenerator; dailyLimit: number }, email = `user-${Math.random()}@example.com`) {
  server = await startTestServer({ ai: ai && { allowedEmails: '*', ...ai } });
  const client = new TestClient(server.app);
  expect((await client.register(email)).status).toBe(201);
  return client;
}

describe('explanation feedback API', () => {
  it('requires sign-in', async () => {
    server = await startTestServer();
    const client = new TestClient(server.app);
    expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(401);
    expect((await client.request('GET', '/api/ai/status')).status).toBe(401);
  });

  it('says who AI feedback is open to without sign-in, and never lists the accounts', async () => {
    const generate: FeedbackGenerator = async () => ({ feedback, usage: { inputTokens: 1, outputTokens: 1 } });
    const cases: [Parameters<typeof startTestServer>[0], AiOpenTo['openTo']][] = [
      [{}, 'nobody'],
      [{ ai: { dailyLimit: 5, allowedEmails: '*', generate } }, 'everyone'],
      [{ ai: { dailyLimit: 5, allowedEmails: ['ray@example.com'], generate } }, 'invited'],
    ];
    for (const [options, openTo] of cases) {
      await server?.close();
      server = await startTestServer(options);
      const res = await new TestClient(server.app).request('GET', '/api/ai/open-to');
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(JSON.parse(text) as AiOpenTo).toEqual({ openTo });
      expect(text).not.toContain('ray@');
    }
  });

  it('reports that AI is off when no API key is configured', async () => {
    const client = await signedIn();
    const status = (await (await client.request('GET', '/api/ai/status')).json()) as AiStatus;
    expect(status).toEqual({ available: false, reason: 'not_configured', dailyLimit: 0, usedToday: 0 });
    const res = await client.request('POST', '/api/ai/explanation-feedback', request);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('ai_unavailable');
  });

  it('returns feedback, records usage, and enforces the daily limit', async () => {
    const calls: FeedbackRequest[] = [];
    const client = await signedIn({
      dailyLimit: 2,
      generate: async (input) => {
        calls.push(input);
        return { feedback, usage: { inputTokens: 1000, outputTokens: 400 } };
      },
    });

    const first = await client.request('POST', '/api/ai/explanation-feedback', request);
    expect(first.status).toBe(200);
    const body = (await first.json()) as FeedbackResponse;
    expect(body).toEqual({ feedback, usedToday: 1, dailyLimit: 2 });
    expect(calls).toEqual([request]);

    expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(200);
    const blocked = await client.request('POST', '/api/ai/explanation-feedback', request);
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe('ai_quota_exceeded');
    expect(calls).toHaveLength(2);

    const [usage] = await server!.database.db.select().from(aiUsage);
    expect(usage).toMatchObject({ day: '2026-09-16', requests: 2, inputTokens: 2000, outputTokens: 800 });
    const status = (await (await client.request('GET', '/api/ai/status')).json()) as AiStatus;
    expect(status).toEqual({ available: true, dailyLimit: 2, usedToday: 2 });

    // 隔天重新計算
    server!.clock.now = new Date('2026-09-17T00:00:01Z');
    expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(200);
  });

  it('does not count failed requests against the limit', async () => {
    let fail = true;
    const client = await signedIn({
      dailyLimit: 1,
      generate: async () => {
        if (fail) throw new FeedbackError('refused', 'declined', { inputTokens: 50, outputTokens: 0 });
        return { feedback, usage: { inputTokens: 10, outputTokens: 10 } };
      },
    });

    const refused = await client.request('POST', '/api/ai/explanation-feedback', request);
    expect(refused.status).toBe(422);
    expect((await refused.json()).error.code).toBe('ai_failed');

    fail = false;
    expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(200);
    const [usage] = await server!.database.db.select().from(aiUsage);
    expect(usage).toMatchObject({ requests: 1, inputTokens: 60, outputTokens: 10 });
  });

  it('validates the request', async () => {
    const client = await signedIn({ dailyLimit: 5, generate: async () => ({ feedback, usage: { inputTokens: 0, outputTokens: 0 } }) });
    const res = await client.request('POST', '/api/ai/explanation-feedback', { ...request, transcript: 'too short' });
    expect(res.status).toBe(400);
    const [usage] = await server!.database.db.select().from(aiUsage);
    expect(usage).toBeUndefined();
  });

  it('passes a typed explanation through to the model', async () => {
    const calls: FeedbackRequest[] = [];
    const client = await signedIn({
      dailyLimit: 5,
      generate: async (input) => {
        calls.push(input);
        return { feedback, usage: { inputTokens: 1, outputTokens: 1 } };
      },
    });
    expect((await client.request('POST', '/api/ai/explanation-feedback', { ...request, typed: true })).status).toBe(200);
    expect(calls).toEqual([{ ...request, typed: true }]);
  });

  it('keeps each user to a few requests per minute', async () => {
    const client = await signedIn({ dailyLimit: 100, generate: async () => ({ feedback, usage: { inputTokens: 0, outputTokens: 0 } }) });
    for (let i = 0; i < 5; i++) {
      expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(200);
    }
    expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(429);
  });
});

describe('feedback prompt and output', () => {
  it('puts the problem, time, language, and transcript in the message', () => {
    const message = buildUserMessage(request);
    expect(message).toContain('Problem: 1. Two Sum (Easy, pattern: Arrays & Hashing)');
    expect(message).toContain('Speaking time: 1:35');
    expect(message).toContain('Feedback language: Traditional Chinese (Taiwan)');
    expect(message).toContain(`<transcript>\n${request.transcript}\n</transcript>`);
  });

  it('says when the explanation was typed instead of spoken, with the writing time', () => {
    const message = buildUserMessage({ ...request, typed: true });
    expect(message).toContain('Typed, not spoken');
    expect(message).toContain('Writing time: 1:35');
    expect(message).not.toContain('Speaking time');
    // 系統提示說明打的講解怎麼評
    expect(EXPLANATION_PROMPT).toContain('typed instead of spoken');
  });

  it('orders points, drops duplicates and bad scores, and trims lists', () => {
    const normalized = normalizeFeedback({
      summary: '  ok  ',
      points: [
        { id: 'edge', score: 1, comment: 'e' },
        { id: 'insight', score: 2, comment: 'i' },
        { id: 'insight', score: 0, comment: 'duplicate' },
        { id: 'complexity', score: 5, comment: 'bad score' },
        { id: 'unknown', score: 1, comment: 'x' },
      ],
      strengths: ['a', '', 'b', 'c', 'd'],
      improvements: [{ quote: 'q', suggestion: '' }, ...Array.from({ length: 6 }, (_, i) => ({ quote: `q${i}`, suggestion: `s${i}` }))],
      improvedScript: 'x'.repeat(5000),
    });
    expect(normalized.summary).toBe('ok');
    expect(normalized.points.map((p) => [p.id, p.score])).toEqual([
      ['insight', 2],
      ['edge', 1],
    ]);
    expect(normalized.strengths).toEqual(['a', 'b', 'c']);
    expect(normalized.improvements.map((i) => i.quote)).toEqual(['q0', 'q1', 'q2', 'q3']);
    expect(normalized.improvedScript).toHaveLength(4000);
  });
});

describe('AI allowlist', () => {
  const generate: FeedbackGenerator = async () => ({ feedback, usage: { inputTokens: 1, outputTokens: 1 } });

  async function withAllowlist(allowedEmails: string[] | '*', email: string) {
    server = await startTestServer({ ai: { generate, dailyLimit: 5, allowedEmails } });
    const client = new TestClient(server.app);
    expect((await client.register(email)).status).toBe(201);
    return client;
  }

  it('lets listed accounts use AI, ignoring case', async () => {
    const client = await withAllowlist(['ray@example.com'], 'Ray@Example.com');
    const status = (await (await client.request('GET', '/api/ai/status')).json()) as AiStatus;
    expect(status).toEqual({ available: true, dailyLimit: 5, usedToday: 0 });
    expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(200);
  });

  it('turns other accounts away before spending anything', async () => {
    let called = false;
    server = await startTestServer({
      ai: {
        dailyLimit: 5,
        allowedEmails: ['ray@example.com'],
        generate: async () => {
          called = true;
          return { feedback, usage: { inputTokens: 1, outputTokens: 1 } };
        },
      },
    });
    const friend = new TestClient(server.app);
    await friend.register('friend@example.com');

    const status = (await (await friend.request('GET', '/api/ai/status')).json()) as AiStatus;
    expect(status).toEqual({ available: false, reason: 'not_allowed', dailyLimit: 0, usedToday: 0 });
    const res = await friend.request('POST', '/api/ai/explanation-feedback', request);
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('ai_not_allowed');
    expect(called).toBe(false);
    const [usage] = await server.database.db.select().from(aiUsage);
    expect(usage).toBeUndefined();
  });

  it('lets nobody in when the list is empty', async () => {
    const client = await withAllowlist([], 'ray@example.com');
    expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(403);
  });

  it('lets every account in with *', async () => {
    const client = await withAllowlist('*', 'anyone@example.com');
    expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(200);
  });
});

describe('behavioral feedback API', () => {
  const behavioral: BehavioralFeedbackRequest = {
    question: 'Tell me about a time you failed.',
    story: { title: 'Pipeline fix', situation: 'Nightly jobs failed.', task: 'I owned the fix.', action: 'I added retries.', result: 'Zero failures.' },
    transcript: 'We had nightly jobs failing and I added retries so they stopped.',
    seconds: 80,
    language: 'en',
  };
  const answer: BehavioralFeedback = {
    summary: 'Specific, but the result needs a number.',
    points: [
      { id: 'situation', score: 2, comment: 'Clear.' },
      { id: 'task', score: 1, comment: 'Say what you owned.' },
      { id: 'action', score: 2, comment: 'Concrete steps.' },
      { id: 'result', score: 1, comment: 'Add a number.' },
      { id: 'ownership', score: 2, comment: 'Mostly I.' },
    ],
    strengths: ['Concrete fix'],
    improvements: [{ quote: 'so they stopped', suggestion: 'Say failures dropped from 8 a month to 0.' }],
    improvedAnswer: 'During my internship, our nightly jobs failed about twice a week...',
  };

  it('returns STAR feedback and shares the daily limit with explanation feedback', async () => {
    const calls: BehavioralFeedbackRequest[] = [];
    const generateBehavioral: BehavioralFeedbackGenerator = async (input) => {
      calls.push(input);
      return { feedback: answer, usage: { inputTokens: 100, outputTokens: 50 } };
    };
    server = await startTestServer({
      ai: { allowedEmails: '*', dailyLimit: 2, generate: async () => ({ feedback, usage: { inputTokens: 1, outputTokens: 1 } }), generateBehavioral },
    });
    const client = new TestClient(server.app);
    await client.register('star@example.com');

    const res = await client.request('POST', '/api/ai/behavioral-feedback', behavioral);
    expect(res.status).toBe(200);
    expect((await res.json()) as BehavioralFeedbackResponse).toEqual({ feedback: answer, usedToday: 1, dailyLimit: 2 });
    expect(calls).toEqual([behavioral]);
    expect((await client.request('POST', '/api/ai/explanation-feedback', request)).status).toBe(200);
    const over = await client.request('POST', '/api/ai/behavioral-feedback', behavioral);
    expect(over.status).toBe(429);
    expect((await over.json()).error.code).toBe('ai_quota_exceeded');
    // 太短的逐字稿在送出前就擋下
    expect((await client.request('POST', '/api/ai/behavioral-feedback', { ...behavioral, transcript: 'too short' })).status).toBe(400);
  });

  it('is off when the server only has explanation feedback', async () => {
    const client = await signedIn({ dailyLimit: 5, generate: async () => ({ feedback, usage: { inputTokens: 0, outputTokens: 0 } }) });
    const res = await client.request('POST', '/api/ai/behavioral-feedback', behavioral);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('ai_unavailable');
  });

  it('puts the notes and transcript in tags, and keeps the five points in order', () => {
    const message = buildBehavioralMessage(behavioral);
    expect(message).toContain('Question: Tell me about a time you failed.');
    expect(message).toContain('<notes>\nTitle: Pipeline fix');
    expect(message).toContain('<transcript>\nWe had nightly jobs failing');
    expect(buildBehavioralMessage({ ...behavioral, story: undefined })).not.toContain('<notes>');
    expect(message).toContain('Speaking time:');
    // 用打字回答的：寫明不是講的，時間是打字的時間
    const typed = buildBehavioralMessage({ ...behavioral, typed: true });
    expect(typed).toContain('Typed, not spoken: the candidate wrote this answer');
    expect(typed).toContain('Writing time:');
    expect(typed).not.toContain('Speaking time:');
    const messy = normalizeBehavioralFeedback({
      ...answer,
      points: [...answer.points.slice().reverse(), { id: 'action', score: 0, comment: 'dup' }, { id: 'extra', score: 2, comment: 'x' }] as unknown[],
    });
    expect(messy.points.map((p) => p.id)).toEqual(['situation', 'task', 'action', 'result', 'ownership']);
    expect(messy.points[2].comment).toBe('Concrete steps.');
  });
});

describe('follow-up questions API', () => {
  const questions: FollowUpQuestion[] = [
    { kind: 'edge', question: 'What if the same number appears twice?', intent: '確認有沒有想到重複值。' },
    { kind: 'optimize', question: 'Could you do it without extra memory?', intent: '看能不能講出取捨。' },
  ];
  const grade: FollowUpGrade = {
    summary: '回答直接，但第二題沒講出取捨。',
    answers: [
      { score: 2, comment: '正確。', betterAnswer: 'I check the map before inserting, so a duplicate pairs with the earlier index.' },
      { score: 1, comment: '要提到排序後雙指標。', betterAnswer: 'If I sort first I can use two pointers with O(1) extra space, but I lose the original indices.' },
    ],
  };

  function followUp(calls: unknown[]): FollowUpGenerator {
    return {
      ask: async (input) => {
        calls.push(input);
        return { feedback: questions, usage: { inputTokens: 10, outputTokens: 5 } };
      },
      grade: async (input) => {
        calls.push(input);
        return { feedback: grade, usage: { inputTokens: 20, outputTokens: 10 } };
      },
    };
  }

  it('asks follow-up questions, grades the answers, and counts each call against the daily limit', async () => {
    const calls: unknown[] = [];
    server = await startTestServer({
      ai: { allowedEmails: '*', dailyLimit: 2, generate: async () => ({ feedback, usage: { inputTokens: 1, outputTokens: 1 } }), followUp: followUp(calls) },
    });
    const client = new TestClient(server.app);
    await client.register('probe@example.com');

    const asked = await client.request('POST', '/api/ai/follow-up-questions', request);
    expect(asked.status).toBe(200);
    expect((await asked.json()) as FollowUpQuestionsResponse).toEqual({ questions, usedToday: 1, dailyLimit: 2 });

    const answers = [
      { question: questions[0].question, answer: 'I check the map before I insert.' },
      { question: questions[1].question, answer: '' },
    ];
    const graded = await client.request('POST', '/api/ai/follow-up-grade', { ...request, answers });
    expect(graded.status).toBe(200);
    expect((await graded.json()) as FollowUpGradeResponse).toEqual({ grade, usedToday: 2, dailyLimit: 2 });
    expect(calls).toEqual([request, { ...request, answers }]);

    const over = await client.request('POST', '/api/ai/follow-up-questions', request);
    expect(over.status).toBe(429);
    // 沒有回答或超過三題就擋下
    expect((await client.request('POST', '/api/ai/follow-up-grade', { ...request, answers: [] })).status).toBe(400);
  });

  it('is off when the server has no follow-up generator', async () => {
    const client = await signedIn({ dailyLimit: 5, generate: async () => ({ feedback, usage: { inputTokens: 0, outputTokens: 0 } }) });
    const res = await client.request('POST', '/api/ai/follow-up-questions', request);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('ai_unavailable');
  });

  it('keeps at most three known questions, and gives every answer a grade in order', () => {
    const cleaned = normalizeFollowUpQuestions({
      questions: [
        { kind: 'nonsense', question: 'Skip me', intent: '' },
        ...questions,
        { kind: 'complexity', question: '  Why is it O(n)?  ', intent: 'x' },
        { kind: 'edge', question: 'A fourth one', intent: 'x' },
      ],
    });
    expect(cleaned.map((q) => q.question)).toEqual([questions[0].question, questions[1].question, 'Why is it O(n)?']);
    expect(() => normalizeFollowUpQuestions({ questions: [] })).toThrow();

    const short = normalizeGrade({ summary: 'ok', answers: [{ score: 2, comment: 'good', betterAnswer: 'x' }, { score: 7 }] }, 3);
    expect(short.answers.map((a) => a.score)).toEqual([2, 0, 0]);

    const message = buildGradeMessage({ ...request, answers: [{ question: 'Why?', answer: 'Because.' }] });
    expect(message).toContain('<transcript>\nI use a hash map');
    expect(message).toContain('Follow-up 1: Why?\n<answer>\nBecause.\n</answer>');
  });
});
