import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { SaveStatus, useAutosave } from '../components/autosave';
import { SpotArt } from '../components/SpotArt';
import { ChatReply } from '../components/ChatPromptPanel';
import { useToast } from '../components/toast';
import { ChevronDownIcon, Dialog, MicIcon, PageHead, Sheet } from '../components/ui';
import {
  BEHAVIORAL_QUESTIONS,
  BEHAVIORAL_THEMES,
  STAR_PARTS,
  STAR_PHRASES,
  type BehavioralQuestion,
  type BehavioralTheme,
  type StarPart,
} from '../data/behavioral';
import { useI18n } from '../i18n';
import { needsMoreAction, storiesByTheme, storyLength } from '../lib/stories';
import { createStory, deleteStory, discardEmptyStories, saveStory } from '../store/actions';
import type { StoryRecord } from '../store/db';
import { formatDuration } from '../lib/dates';
import { useRehearsals, useStories, useStory } from '../store/queries';

/** 行為面試：每個主題有沒有故事、我的故事、常見題目 */
export function StoriesPage() {
  const { t, fmt } = useI18n();
  const stories = useStories();
  const rehearsals = useRehearsals();
  const navigate = useNavigate();
  const [theme, setTheme] = useState<BehavioralTheme | null>(null);
  // 按了「新增故事」卻什麼都沒寫就回來的，不留在列表上
  useEffect(() => {
    void discardEmptyStories();
  }, []);
  const byTheme = useMemo(() => storiesByTheme(stories ?? []), [stories]);
  const covered = BEHAVIORAL_THEMES.filter((th) => byTheme.get(th)!.length > 0).length;
  const s = t.stories;

  /** 新增一個故事（可以先標好主題），直接打開來寫 */
  const start = async (themes: BehavioralTheme[] = []) => navigate(`/stories/${await createStory(themes)}`);
  // 常見題目照主題收起來；上面的主題格子選了一個主題，就只放那一組、打開
  const groups = (theme ? [theme] : BEHAVIORAL_THEMES).map((th) => ({ theme: th, questions: BEHAVIORAL_QUESTIONS.filter((q) => q.theme === th) }));

  return (
    <div className="page">
      <PageHead title={s.title} lede={s.lede} info={s.info} />
      <div className="stack">
        <Sheet
          title={t.rehearse.practiceTitle}
          id="practice"
          info={t.rehearse.practiceNote}
          actions={
            <Link className="btn btn-primary btn-small" to="/stories/practice">
              {t.rehearse.practiceButton}
            </Link>
          }
        >
          {rehearsals && rehearsals.length > 0 && (
            <ul className="story-list">
              {rehearsals.slice(0, 5).map((r) => {
                const question = BEHAVIORAL_QUESTIONS.find((q) => q.id === r.questionId);
                const story = stories?.find((st) => st.id === r.storyId);
                const total = r.feedback?.points.reduce((sum, p) => sum + p.score, 0);
                return (
                  <li key={r.uid} className="story-row rehearsal-row">
                    <span className="story-title" lang="en">
                      {question?.en ?? r.questionId}
                    </span>
                    <span className="sheet-note">
                      {t.rehearse.historyLine(fmt.day(r.day), formatDuration(r.usedSec), story ? story.title || s.untitled : t.rehearse.noStory)}
                      {/* 一行的中間不要有句號（AI 回饋裡的總分是一句話，這裡另外寫） */}
                      {total !== undefined && ` · ${t.rehearse.historyScore(total, r.feedback!.points.length * 2)}`}
                    </span>
                    {r.typed && <span className="chip">{t.mock.typedTag}</span>}
                    {r.chatReply && <ChatReply text={r.chatReply} />}
                  </li>
                );
              })}
            </ul>
          )}
        </Sheet>

        <Sheet title={s.coverageTitle} id="coverage" note={s.coverageNote(covered, BEHAVIORAL_THEMES.length)}>
          <ul className="sheet-body theme-grid">
            {BEHAVIORAL_THEMES.map((th) => {
              const n = byTheme.get(th)!.length;
              return (
                <li key={th}>
                  <button
                    type="button"
                    className="theme-cell"
                    data-empty={n === 0 || undefined}
                    aria-pressed={theme === th}
                    title={s.themes[th].hint}
                    onClick={() => setTheme(theme === th ? null : th)}
                  >
                    <span className="theme-name">{s.themes[th].name}</span>
                    <span className="theme-count">{n === 0 ? s.noStory : s.storyCount(n)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Sheet>

        <Sheet
          title={s.myTitle}
          id="my-stories"
          count={stories?.length}
          actions={
            <button type="button" className="btn btn-primary btn-small" onClick={() => void start()}>
              {s.newStory}
            </button>
          }
        >
          {stories === undefined ? null : stories.length === 0 ? (
            <div className="sheet-empty sheet-empty-art">
              <SpotArt spot="notebook" />
              <p>{s.emptyList}</p>
            </div>
          ) : (
            <ul className="story-list">
              {stories.map((story) => (
                <li key={story.id}>
                  <Link className="story-row" to={`/stories/${story.id}`}>
                    <span className="story-title">{story.title || s.untitled}</span>
                    <span className="story-themes">
                      {story.themes.map((th) => (
                        <span key={th} className="chip">
                          {s.themes[th].name}
                        </span>
                      ))}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Sheet>

        <Sheet
          title={theme ? s.questionsFor(s.themes[theme].name) : s.questionsTitle}
          id="questions"
          info={s.questionsNote}
          actions={
            theme && (
              <button type="button" className="btn btn-quiet btn-small" onClick={() => setTheme(null)}>
                {s.showAll}
              </button>
            )
          }
        >
          <div className="sheet-body question-groups">
            {groups.map((group) => (
              <details key={group.theme} className="question-group" open={theme === group.theme}>
                <summary>
                  <span className="question-group-name">{s.themes[group.theme].name}</span>
                  <span className="question-group-count">{s.questionCount(group.questions.length)}</span>
                  <ChevronDownIcon />
                </summary>
                <ul className="question-list">
                  {group.questions.map((q) => (
                    <QuestionItem key={q.id} question={q} mine={byTheme.get(q.theme)!} onWrite={() => void start([q.theme])} />
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </Sheet>
      </div>
    </div>
  );
}

/** 一題常見題目：英文題目、面試官想看什麼、直接練這題，和這個主題的故事 */
function QuestionItem({ question: q, mine, onWrite }: { question: BehavioralQuestion; mine: readonly StoryRecord[]; onWrite: () => void }) {
  const { t, locale } = useI18n();
  const s = t.stories;
  return (
    <li className="question-item">
      <p className="question-en" id={`question-${q.id}`} lang="en">
        {q.en}
      </p>
      {locale === 'zh-TW' && <p className="question-zh">{q.zh}</p>}
      {/* 已經在主題的分組裡，不再標主題 */}
      <p className="question-focus">{s.lookingFor(locale === 'zh-TW' ? q.focus.zh : q.focus.en)}</p>
      <div className="question-actions">
        <Link className="btn btn-small" to={`/stories/practice?question=${q.id}`} aria-describedby={`question-${q.id}`}>
          <MicIcon />
          {s.practiceThis}
        </Link>
        <p className="question-stories">
          {mine.length > 0 ? (
            <>
              {s.yourStories}{' '}
              {mine.map((story, i) => (
                <Fragment key={story.id}>
                  {i > 0 && ', '}
                  <Link to={`/stories/${story.id}`}>{story.title || s.untitled}</Link>
                </Fragment>
              ))}
            </>
          ) : (
            <button type="button" className="btn btn-quiet btn-small" onClick={onWrite}>
              {s.writeOne}
            </button>
          )}
        </p>
      </div>
    </li>
  );
}

/** 寫一個故事 */
export function StoryPage() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const story = useStory(id);
  if (story === undefined) return <div className="page" aria-busy="true" />;
  if (story === null) {
    return (
      <div className="page">
        <PageHead title={t.stories.notFound} />
        <Link className="btn" to="/stories">
          {t.stories.back}
        </Link>
      </div>
    );
  }
  return <StoryEditor key={story.id} story={story} />;
}

type StoryDraft = Omit<StoryRecord, 'id' | 'updatedAt'>;

/** 練習頁的連結（RehearsePage 讀這些參數） */
function practiceWithStory(storyId: string, theme: BehavioralTheme | undefined): string {
  const params = new URLSearchParams({ story: storyId, ...(theme ? { theme } : {}) });
  return `/stories/practice?${params}`;
}

function StoryEditor({ story }: { story: StoryRecord }) {
  const { t, locale } = useI18n();
  const s = t.stories;
  const navigate = useNavigate();
  const toast = useToast();
  const [draft, setDraft] = useState<StoryDraft>(() => ({
    title: story.title,
    situation: story.situation,
    task: story.task,
    action: story.action,
    result: story.result,
    themes: story.themes,
  }));
  const status = useAutosave(draft, (value) => saveStory(story.id, value));
  const [confirm, setConfirm] = useState(false);
  const update = (patch: Partial<StoryDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const toggleTheme = (theme: BehavioralTheme) => {
    const next = new Set(draft.themes);
    if (next.has(theme)) next.delete(theme);
    else next.add(theme);
    update({ themes: BEHAVIORAL_THEMES.filter((th) => next.has(th)) });
  };
  /** 點一個開頭句，接在那一段的最後面 */
  const addPhrase = (part: StarPart, phrase: string) => {
    const before = draft[part].trimEnd();
    update({ [part]: `${before}${before ? ' ' : ''}${phrase.replace(/…$/, '')}` });
  };
  const length = storyLength(draft);
  const minutes = (Math.round((length.seconds / 60) * 10) / 10).toString();

  const remove = async () => {
    setConfirm(false);
    await deleteStory(story.id);
    toast(s.deleted);
    navigate('/stories');
  };

  return (
    <div className="page">
      <p className="back-link">
        <Link to="/stories">← {s.back}</Link>
      </p>
      <PageHead title={draft.title || s.untitled}>
        {/* 寫好了直接用這個故事練：帶這個故事的第一個主題，抽一題那個主題的題目 */}
        <div className="btn-row page-head-actions">
          <Link className="btn btn-small" to={practiceWithStory(story.id, draft.themes[0])}>
            <MicIcon />
            {s.practiceStory}
          </Link>
        </div>
      </PageHead>
      <div className="stack">
        <Sheet title={s.editorTitle} id="story" actions={<SaveStatus status={status} />}>
          <div className="sheet-body story-form">
            <label className="field">
              <span className="field-label">{s.titleLabel}</span>
              <input className="input" value={draft.title} maxLength={120} placeholder={s.titlePlaceholder} onChange={(e) => update({ title: e.target.value })} />
            </label>
            <fieldset className="field story-themes-field">
              <legend className="field-label">{s.themesLabel}</legend>
              <div className="pill-group">
                {BEHAVIORAL_THEMES.map((th) => (
                  <button key={th} type="button" aria-pressed={draft.themes.includes(th)} title={s.themes[th].hint} onClick={() => toggleTheme(th)}>
                    {s.themes[th].name}
                  </button>
                ))}
              </div>
            </fieldset>
            {STAR_PARTS.map((part) => (
              <div className="field" key={part}>
                <label className="field-label" htmlFor={`story-${part}`}>
                  {s.parts[part].name}
                </label>
                <span className="field-hint">{s.parts[part].hint}</span>
                <textarea
                  id={`story-${part}`}
                  className="input story-text"
                  lang="en"
                  rows={part === 'action' ? 6 : 3}
                  maxLength={part === 'action' ? 5000 : 3000}
                  value={draft[part]}
                  placeholder={STAR_PHRASES[part][0].en}
                  onChange={(e) => update({ [part]: e.target.value })}
                />
                <div className="story-phrases" aria-label={s.phrasesLabel(s.parts[part].name)}>
                  {STAR_PHRASES[part].map((phrase) => (
                    <button
                      key={phrase.en}
                      type="button"
                      className="phrase-chip"
                      lang="en"
                      title={locale === 'zh-TW' ? phrase.zh : undefined}
                      onClick={() => addPhrase(part, phrase.en)}
                    >
                      {phrase.en}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {length.verdict !== 'empty' && (
              <p className="story-length" data-verdict={length.verdict}>
                {s.length(length.words, minutes)}
                {length.verdict === 'short' && ` ${s.tooShort}`}
                {length.verdict === 'long' && ` ${s.tooLong}`}
                {needsMoreAction(length) && ` ${s.moreAction}`}
              </p>
            )}
          </div>
        </Sheet>
        <div className="btn-row">
          <button type="button" className="btn btn-danger" onClick={() => setConfirm(true)}>
            {s.deleteStory}
          </button>
        </div>
      </div>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={s.confirmDeleteTitle}
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setConfirm(false)}>
              {t.common.cancel}
            </button>
            <button className="btn btn-danger" onClick={() => void remove()}>
              {s.deleteStory}
            </button>
          </>
        }
      >
        <p>{s.confirmDelete}</p>
      </Dialog>
    </div>
  );
}
