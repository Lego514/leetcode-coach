import { useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { SaveStatus, useAutosave } from '../components/autosave';
import { ScriptBuilder } from '../components/ScriptBuilder';
import { hasStepNotes, SolvingStepsSheet } from '../components/SolvingSteps';
import { CodeTextarea } from '../components/CodeTextarea';
import { EditAttemptDialog } from '../components/EditAttemptDialog';
import { RecordDialog } from '../components/RecordDialog';
import { MoreMenu } from '../components/MoreMenu';
import { NavIcon } from '../components/NavIcon';
import { ScheduleWhy } from '../components/ScheduleWhy';
import { ReferenceExplanation, useHasExplanation } from '../components/ReferenceExplanation';
import { NodeIcon } from '../components/TreeArt';
import { useToast } from '../components/toast';
import { CheckIcon, DifficultyTag, Dialog, lastResultLabel, LeetCodeLink, MasteryCell, MicIcon, PageHead, Sheet, stageLabel } from '../components/ui';
import { EXPLANATION_SCAFFOLD, MOCK_MINUTES } from '../data/interview';
import { STUDY_LISTS } from '../data/lists';
import { getPattern } from '../data/patterns';
import type { Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { diffDays } from '../lib/dates';
import { LANGUAGES } from '../lib/languages';
import { conquests } from '../lib/motivation';
import { stuckKinds } from '../lib/stuck';
import { recallOn, stageOf } from '../lib/srs';
import { dueState } from '../lib/stats';
import { nodeFor, recallPercent } from '../lib/tree';
import { deleteCustomProblem, resetProgress, saveNote, setCompanies } from '../store/actions';
import type { AttemptRecord, NoteRecord } from '../store/db';
import { explainLatest, retentionOf } from '../store/progress';
import {
  useAttemptsFor,
  useCatalog,
  useExplanationsFor,
  useCompanies,
  useMetaMap,
  useNote,
  useProgress,
  useSettings,
  useToday,
} from '../store/queries';

export function ProblemDetailPage() {
  const { t } = useI18n();
  const { id } = useParams();
  const catalog = useCatalog();
  const problem = catalog.byId.get(Number(id));

  if (!problem && !catalog.loaded) return null;
  if (!problem) {
    return (
      <div className="page">
        <Link className="back-link" to="/problems">
          {t.common.backToProblems}
        </Link>
        <PageHead title={t.common.problemNotFound} lede={t.detail.notFoundLede(id ?? '')} />
      </div>
    );
  }
  return <ProblemDetail key={problem.id} problem={problem} />;
}

function ProblemDetail({ problem }: { problem: Problem }) {
  const { t, fmt, locale } = useI18n();
  const day = useToday();
  const progress = useProgress(problem.id);
  const attempts = useAttemptsFor(problem.id);
  const explanations = useExplanationsFor(problem.id);
  const retention = retentionOf(useSettings());
  const [recording, setRecording] = useState(false);
  const pattern = getPattern(problem.pattern, locale);
  const lists = STUDY_LISTS.filter((l) => l.problemIds.includes(problem.id));

  // 在演算法樹上的樣子：征服過的題目結果實
  const node = nodeFor(progress ?? undefined, conquests(attempts ?? []).length > 0, day);
  // 為什麼下次複習排這天：照最後一次的評分、時間、提示、卡在哪算給你看
  const target = MOCK_MINUTES[problem.difficulty];
  const why = attempts && explanations ? explainLatest(attempts, retention, target, explanations) : null;
  // 寫得不順被提早拉回來確認的題：寫「該確認了」，不寫逾期、不用紅字
  const due = progress ? dueState(progress, day) : undefined;
  const recall = progress ? recallOn(progress, day) : undefined;
  const stage = progress ? stageOf(progress) : undefined;

  return (
    <div className="page">
      <Link className="back-link" to="/problems">
        {t.common.backToProblems}
      </Link>
      <PageHead title={`${problem.id}. ${problem.title}`}>
        <div className="detail-meta">
          <MasteryCell progress={progress} label={stageLabel(t, progress, day)} today={day} />
          <DifficultyTag difficulty={problem.difficulty} />
          <Link to={`/patterns/${pattern.id}`}>{pattern.name}</Link>
          {lists.map((l) => (
            <span key={l.id} className="chip">
              {l.name}
            </span>
          ))}
          {problem.custom && <span className="chip">{t.common.customTag}</span>}
          {problem.premium && <span>{t.common.premium}</span>}
          <LeetCodeLink slug={problem.slug}>{t.common.solveOnLeetCode}</LeetCodeLink>
        </div>
        {/* 一個主要的按鈕；不計時記錄、模擬面試、講解、白板收在「⋯」 */}
        <div className="btn-row" style={{ marginTop: 16 }}>
          <Link className="btn btn-primary" to={`/practice/${problem.id}`}>
            {t.detail.startPractice}
          </Link>
          <MoreMenu>
            <button type="button" className="more-menu-item" onClick={() => setRecording(true)}>
              <CheckIcon />
              {t.detail.recordDirectly}
            </button>
            <Link className="more-menu-item" to={`/mock?problem=${problem.id}`}>
              <NavIcon name="mock" />
              {t.detail.mockThis}
            </Link>
            <Link className="more-menu-item" to={`/mock?problem=${problem.id}&kind=explain`}>
              <MicIcon />
              {t.detail.explainThis}
            </Link>
            <Link className="more-menu-item" to={`/board/${problem.id}`}>
              <NavIcon name="board" />
              {t.detail.board}
            </Link>
          </MoreMenu>
        </div>
      </PageHead>

      <div className="split">
        <div className="stack">
          <SolvingStepsSheet key={problem.id} problemId={problem.id} title={t.solving.detailTitle} collapsible />
          <NotesEditor problemId={problem.id} />
          <ReferenceSheet problemId={problem.id} />
        </div>
        <div className="stack">
          <Sheet title={t.detail.scheduleTitle} id="schedule">
            <div className="sheet-body">
              {progress ? (
                <>
                  {/* 這一題在演算法樹上的樣子，跟樹上和圖例畫的一樣 */}
                  <div className="tree-node-fact">
                    <NodeIcon node={node} />
                    <p>
                      <span className="tree-node-label">{t.detail.onTree}</span>
                      {node.kind === 'sprout'
                        ? t.tree.legend.sprout
                        : node.kind === 'leaf' && (node.shade === 'fading' || node.shade === 'faded')
                          ? t.tree.legend[node.shade]
                          : t.tree.legend.leaf}
                      {node.kind === 'leaf' && node.fruit && <span className="tree-node-fruit">{t.tree.legend.fruit}</span>}
                    </p>
                  </div>
                  {/* 一直看得到的三行：哪天複習、現在還記得幾 %、上次的結果；記憶、做過幾次收在「詳細」 */}
                  <dl className="facts">
                    <dt>{t.detail.nextReview}</dt>
                    <dd className={due === 'overdue' ? 'overdue' : undefined}>
                      {t.detail.nextReviewValue(fmt.day(progress.due), due === 'confirm' ? t.detail.confirmNow : t.date.relative(diffDays(day, progress.due)))}
                      {due === 'confirm' && <span className="stage-next">{t.detail.confirmEarly}</span>}
                    </dd>
                    {recall !== undefined && (
                      <>
                        <dt>{t.detail.recallNow}</dt>
                        <dd>{recallPercent(recall)}%</dd>
                      </>
                    )}
                    <dt>{t.detail.lastResult}</dt>
                    <dd>{lastResultLabel(t, progress)}</dd>
                  </dl>
                  {/* 記得住但還沒講清楚：只差講解就是已熟練 */}
                  {stage === 'remembered' && (
                    <p className="stage-next schedule-next-step">
                      {t.detail.explainToMaster} <Link to={`/mock?problem=${problem.id}&kind=explain`}>{t.detail.explainThis}</Link>
                    </p>
                  )}
                  {why && <ScheduleWhy explanation={why} target={target} />}
                  <details className="schedule-why schedule-more">
                    <summary>{t.detail.scheduleMore}</summary>
                    <dl className="facts">
                      <dt>{t.detail.stage}</dt>
                      <dd>{t.stages[stageOf(progress)]}</dd>
                      {recall !== undefined && (
                        <>
                          <dt>{t.detail.memory}</dt>
                          <dd>{t.detail.memoryValue(Math.round(progress.stability), Math.round(progress.difficulty * 10) / 10)}</dd>
                        </>
                      )}
                      <dt>{t.detail.attempts}</dt>
                      <dd>{t.detail.times(progress.attempts)}</dd>
                      <dt>{t.detail.lapses}</dt>
                      <dd>{t.detail.times(progress.lapses)}</dd>
                      <dt>{t.detail.firstDone}</dt>
                      <dd>{fmt.day(progress.firstDay)}</dd>
                    </dl>
                  </details>
                </>
              ) : (
                <p className="sheet-note">{t.detail.notStarted}</p>
              )}
            </div>
          </Sheet>
          <CompanyEditor problemId={problem.id} />
          <History problem={problem} />
          <DangerZone problem={problem} hasProgress={!!progress} />
        </div>
      </div>

      <RecordDialog
        problem={recording ? problem : null}
        mode={progress ? 'review' : 'practice'}
        askIdea={false}
        onClose={() => setRecording(false)}
      />
    </div>
  );
}

function ReferenceSheet({ problemId }: { problemId: number }) {
  const { t } = useI18n();
  const hasExplanation = useHasExplanation(problemId);
  if (!hasExplanation) return null;
  return (
    <Sheet title={t.reference.title} id="reference">
      <div className="sheet-body">
        <ReferenceExplanation problemId={problemId} />
      </div>
    </Sheet>
  );
}

type NoteDraft = Omit<NoteRecord, 'problemId' | 'updatedAt'>;

function NotesEditor({ problemId }: { problemId: number }) {
  const { t } = useI18n();
  const note = useNote(problemId);
  const settings = useSettings();
  if (note === undefined) {
    return (
      <Sheet title={t.detail.notesTitle} id="notes">
        <p className="sheet-empty">{t.common.loading}</p>
      </Sheet>
    );
  }
  return <NotesForm problemId={problemId} initial={note} defaultLanguage={settings.language} />;
}

function NotesForm({
  problemId,
  initial,
  defaultLanguage,
}: {
  problemId: number;
  initial: NoteRecord | null;
  defaultLanguage: string;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<NoteDraft>(() => ({
    idea: initial?.idea ?? '',
    explanation: initial?.explanation ?? '',
    time: initial?.time ?? '',
    space: initial?.space ?? '',
    pitfalls: initial?.pitfalls ?? '',
    code: initial?.code ?? '',
    language: initial?.language ?? defaultLanguage,
  }));
  const status = useAutosave(draft, (value) => saveNote(problemId, value));
  const update = (patch: Partial<NoteDraft>) => setDraft((d) => ({ ...d, ...patch }));
  // 解題步驟在上面另一個表單裡編輯，這裡讀最新的內容
  const steps = useNote(problemId)?.steps;
  const [writing, setWriting] = useState(false);

  return (
    <Sheet title={t.detail.notesTitle} id="notes" actions={<SaveStatus status={status} />}>
      <div className="sheet-body stack" style={{ gap: 18 }}>
        <label className="field">
          <span className="field-label">{t.detail.idea}</span>
          <input
            className="input"
            value={draft.idea}
            onChange={(e) => update({ idea: e.target.value })}
            placeholder={t.detail.ideaPlaceholder}
          />
        </label>

        <div className="field">
          <label className="field-label" htmlFor="explanation">
            {t.detail.explanation}
          </label>
          <span className="field-hint" id="explanation-hint">
            {t.detail.explanationHint}
          </span>
          <textarea
            id="explanation"
            className="textarea"
            rows={5}
            lang="en"
            aria-describedby="explanation-hint"
            value={draft.explanation}
            onChange={(e) => update({ explanation: e.target.value })}
            placeholder={EXPLANATION_SCAFFOLD}
          />
          {(!draft.explanation || hasStepNotes(steps)) && (
            <div className="btn-row">
              {hasStepNotes(steps) && (
                <button type="button" className="btn btn-small" onClick={() => setWriting(true)}>
                  {t.solving.writeScript}
                </button>
              )}
              {!draft.explanation && (
                <button type="button" className="btn btn-small" onClick={() => update({ explanation: EXPLANATION_SCAFFOLD })}>
                  {t.detail.insertScaffold}
                </button>
              )}
            </div>
          )}
          <ScriptBuilder
            open={writing}
            onClose={() => setWriting(false)}
            steps={steps}
            current={draft.explanation}
            onUse={(script) => {
              setWriting(false);
              update({ explanation: script });
            }}
          />
        </div>

        <div className="form-grid">
          <label className="field">
            <span className="field-label">{t.detail.time}</span>
            <input className="input" value={draft.time} onChange={(e) => update({ time: e.target.value })} placeholder="O(n)" />
          </label>
          <label className="field">
            <span className="field-label">{t.detail.space}</span>
            <input className="input" value={draft.space} onChange={(e) => update({ space: e.target.value })} placeholder="O(n)" />
          </label>
        </div>

        <label className="field">
          <span className="field-label">{t.detail.pitfalls}</span>
          <textarea
            className="textarea"
            rows={3}
            value={draft.pitfalls}
            onChange={(e) => update({ pitfalls: e.target.value })}
            placeholder={t.detail.pitfallsPlaceholder}
          />
        </label>

        <div className="field">
          <div className="btn-row" style={{ justifyContent: 'space-between' }}>
            <label className="field-label" htmlFor="code">
              {t.detail.code}
            </label>
            <label className="visually-hidden" htmlFor="code-language">
              {t.detail.codeLanguage}
            </label>
            <select
              id="code-language"
              className="select"
              style={{ width: 'auto', minHeight: 30, padding: '2px 8px' }}
              value={draft.language}
              onChange={(e) => update({ language: e.target.value })}
            >
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <CodeTextarea
            id="code"
            value={draft.code}
            onChange={(code) => update({ code })}
            aria-describedby="code-hint"
            placeholder={t.detail.codePlaceholder}
          />
          <span className="field-hint" id="code-hint">
            {t.detail.codeHint}
          </span>
        </div>
      </div>
    </Sheet>
  );
}

function CompanyEditor({ problemId }: { problemId: number }) {
  const { t } = useI18n();
  const metaMap = useMetaMap();
  const known = useCompanies();
  const [text, setText] = useState('');
  const companies = metaMap.get(problemId)?.companies ?? [];

  function add() {
    const name = text.trim();
    if (!name) return;
    void setCompanies(problemId, [...companies, name]);
    setText('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    }
  }

  return (
    <Sheet title={t.detail.companiesTitle} id="companies" info={t.detail.companiesNote}>
      <div className="sheet-body">
        <div className="tag-editor">
          {companies.map((c) => (
            <span key={c} className="chip">
              {c}
              <button
                type="button"
                className="chip-remove"
                aria-label={t.detail.removeCompany(c)}
                onClick={() => void setCompanies(problemId, companies.filter((x) => x !== c))}
              >
                ×
              </button>
            </span>
          ))}
          <input
            className="input"
            list="company-options"
            aria-label={t.detail.addCompany}
            placeholder={t.detail.companyPlaceholder}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <datalist id="company-options">
            {known
              .filter((c) => !companies.includes(c))
              .map((c) => (
                <option key={c} value={c} />
              ))}
          </datalist>
        </div>
      </div>
    </Sheet>
  );
}

/** 練習紀錄；每一筆都可以改（選錯結果、時間打錯）或刪掉 */
function History({ problem }: { problem: Problem }) {
  const { t, fmt } = useI18n();
  const attempts = useAttemptsFor(problem.id);
  const [editing, setEditing] = useState<AttemptRecord | null>(null);
  return (
    <Sheet title={t.detail.historyTitle} count={attempts?.length} id="history">
      <div className="sheet-body">
        {!attempts?.length ? (
          <p className="sheet-note">{t.detail.historyEmpty}</p>
        ) : (
          <ul className="history">
            {attempts.map((a) => (
              <li key={a.id}>
                <span>
                  {/* 複習頁只回想的：用回想的說法，寫「只回想」 */}
                  {a.recalled ? t.review.recallRatings[a.rating].label : t.ratings[a.rating].label}
                  <span className="history-when">
                    {t.detail.historyDetail(a.recalled ? t.detail.recalledMode : t.modes[a.mode], a.minutes, a.hints, a.sawSolution)}
                  </span>
                  {/* 舊紀錄的「漏了邊界」「有 bug」照現在的「邏輯／邊界」顯示 */}
                  {stuckKinds(a.stuck).map((reason) => (
                    <span key={reason} className="chip">
                      {t.stuck.reasons[reason].name}
                    </span>
                  ))}
                  {a.stuckNote && <q className="history-stuck-note">{a.stuckNote}</q>}
                </span>
                <span className="history-side">
                  <span className="history-when history-date">{fmt.day(a.day)}</span>
                  <button
                    className="btn btn-small btn-quiet"
                    aria-label={t.editAttempt.historyLabel(fmt.day(a.day))}
                    onClick={() => setEditing(a)}
                  >
                    {t.editAttempt.action}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <EditAttemptDialog edit={editing && { problem, attempt: editing }} onClose={() => setEditing(null)} />
    </Sheet>
  );
}

function DangerZone({ problem, hasProgress }: { problem: Problem; hasProgress: boolean }) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState<'reset' | 'delete' | null>(null);
  const toast = useToast();
  const navigate = useNavigate();

  if (!hasProgress && !problem.custom) return null;

  async function run() {
    if (confirm === 'reset') {
      await resetProgress(problem.id);
      toast(t.detail.resetDone);
    } else if (confirm === 'delete') {
      await deleteCustomProblem(problem.id);
      toast(t.detail.deleted(problem.title));
      navigate('/problems?list=custom');
    }
    setConfirm(null);
  }

  return (
    <Sheet title={t.detail.resetTitle} id="danger">
      <div className="sheet-body btn-row">
        {hasProgress && (
          <button className="btn btn-danger" onClick={() => setConfirm('reset')}>
            {t.detail.resetProgress}
          </button>
        )}
        {problem.custom && (
          <button className="btn btn-danger" onClick={() => setConfirm('delete')}>
            {t.detail.deleteProblem}
          </button>
        )}
      </div>
      <Dialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === 'delete' ? t.detail.confirmDeleteTitle : t.detail.confirmResetTitle}
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setConfirm(null)}>
              {t.common.cancel}
            </button>
            <button className="btn btn-danger" onClick={() => void run()}>
              {confirm === 'delete' ? t.detail.deleteProblem : t.detail.resetProgress}
            </button>
          </>
        }
      >
        <p>{confirm === 'delete' ? t.detail.confirmDelete : t.detail.confirmReset}</p>
      </Dialog>
    </Sheet>
  );
}
