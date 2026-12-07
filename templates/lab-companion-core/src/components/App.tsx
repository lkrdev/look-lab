import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Code2,
  Columns,
  Compass,
  Copy,
  Eye,
  ExternalLink,
  FileText,
  GitBranch,
  Home,
  List,
  Loader2,
  Moon,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  Terminal,
  Zap,
} from 'lucide-react';
import { BAKED_CHECKPOINTS_B64, BAKED_PROGRAM_SPEC } from 'virtual:lab-spec';
import type {
  ContentBlock,
  LabDefinitionSpec,
  LabId,
  LabProgramSpec,
  LayoutMode,
  LearnerContext,
  PersistedProgress,
  PortalView,
  QuizResultRecord,
  RolePreviewMode,
  TaskFeedbackRecord,
  ThemeMode,
  VerificationResult,
  WorkflowMode,
} from '../schema/labSpec';
import {
  fetchBenchmarkTableWidget,
  fetchLearnerContext,
  fetchMetricBannerWidget,
  initLookerBridge,
  type LookerBridge,
  type MetricBannerResult,
} from '../services/lookerApi';
import {
  createDefaultProgress,
  loadLearnerProgress,
  recordPortalHeartbeat,
  saveLearnerProgress,
} from '../services/progressStore';
import { getProgramSpec, getTaskPreviewCriteria, hydrateBakedSpec } from '../services/specLoader';
import { verifyTask } from '../services/verifierEngine';
import { ChallengeTaskCard } from './ChallengeTaskCard';
import { CheckpointCard } from './CheckpointCard';
import { ConceptDiagramCard } from './ConceptDiagramCard';
import { FillCodeCard } from './FillCodeCard';
import { HomeView } from './HomeView';
import { HowItWorksView } from './HowItWorksView';
import { QuizCard } from './QuizCard';
import { RichText } from './RichText';
import { TaskFeedbackBar } from './TaskFeedbackBar';

hydrateBakedSpec(BAKED_PROGRAM_SPEC, BAKED_CHECKPOINTS_B64);

export function resolveEffectiveIsDeveloper(
  canDevelop: boolean,
  rolePreview?: RolePreviewMode,
  previewOverride?: 'auto' | 'developer' | 'consumer'
): boolean {
  if (previewOverride === 'consumer') return false;
  if (previewOverride === 'developer') return true;
  if (!canDevelop) return false;
  return rolePreview !== 'consumer';
}

export function filterVisibleLabs(labs: LabDefinitionSpec[], effectiveIsDeveloper: boolean): LabDefinitionSpec[] {
  return labs.filter((lab) => effectiveIsDeveloper || !lab.requiresDeveloper);
}

export function interpolateTemplate(
  raw: string,
  learner: LearnerContext | null,
  spec?: LabProgramSpec | null
): string {
  const userName = learner?.displayName || 'Alex';
  const userAlias = learner?.userAlias || 'learner';
  const personalFolderId = learner?.personalFolderId || '<YOUR_PERSONAL_FOLDER_ID>';
  const projectId = spec?.looker.projectId || '';
  const modelName = spec?.looker.modelName || '';
  const exploreName = spec?.looker.exploreName || '';
  const branchPrefix = spec?.branding.branchPrefix || 'lab/';
  return raw
    .replace(/\{\{userName\}\}/g, userName)
    .replace(/\{\{userAlias\}\}/g, userAlias)
    .replace(/\{\{personalFolderId\}\}/g, personalFolderId)
    .replace(/\{\{projectId\}\}/g, projectId)
    .replace(/\{\{modelName\}\}/g, modelName)
    .replace(/\{\{exploreName\}\}/g, exploreName)
    .replace(/\{\{branchPrefix\}\}/g, branchPrefix);
}

function formatCellValue(value: unknown, format?: 'text' | 'usd' | 'int' | 'percent1' | 'decimal2'): string {
  if (value === null || value === undefined) return '—';
  if (format === 'text' || !format) return String(value);
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  if (format === 'usd') return `$${Math.round(num).toLocaleString()}`;
  if (format === 'int') return Math.round(num).toLocaleString();
  if (format === 'percent1') return `${(num * 100).toFixed(1)}%`;
  if (format === 'decimal2') return num.toFixed(2);
  return String(value);
}

const CodeSnippetCard: React.FC<{
  title: string;
  code: string;
  copyLabel?: string;
  onCopy: (text: string) => Promise<boolean>;
}> = ({ title, code, copyLabel = 'Copy', onCopy }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await onCopy(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="ql-code-card">
      <div className="ql-code-header">
        <span>{title}</span>
        <button type="button" className="ql-copy-btn" onClick={handleCopy}>
          {copied ? <Check size={13} color="#4ade80" /> : <Copy size={13} />}
          <span>{copied ? 'Copied!' : copyLabel}</span>
        </button>
      </div>
      <pre className="ql-code-pre">{code}</pre>
    </div>
  );
};

export const App: React.FC = () => {
  const spec = useMemo(() => getProgramSpec(), []);
  const [bridge, setBridge] = useState<LookerBridge | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [learner, setLearner] = useState<LearnerContext | null>(null);
  const [progress, setProgress] = useState<PersistedProgress>(() => createDefaultProgress('0'));
  const [activeView, setActiveView] = useState<PortalView>('home');
  const [activeTaskId, setActiveTaskId] = useState<string>(() => spec.labs[0]?.tasks[0]?.id ?? '');
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>('web_ide');
  const [runningTaskIds, setRunningTaskIds] = useState<Record<string, boolean>>({});
  const [resultsByTask, setResultsByTask] = useState<Record<string, VerificationResult>>({});
  const [metricBanners, setMetricBanners] = useState<Record<string, MetricBannerResult>>({});
  const [benchmarkTables, setBenchmarkTables] = useState<Record<string, Array<Array<Record<string, unknown>>>>>({});
  const [loadingWidgets, setLoadingWidgets] = useState<Record<string, boolean>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [previewRoleTick, setPreviewRoleTick] = useState(0);
  const [copiedVideoUrl, setCopiedVideoUrl] = useState<string | null>(null);

  const theme: ThemeMode = progress.preferredTheme ?? 'light';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const interpolate = useCallback(
    (raw: string) => interpolateTemplate(raw, learner, spec),
    [learner, spec]
  );

  useEffect(() => {
    const timer = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onPreviewUpdate = () => setPreviewRoleTick((n) => n + 1);
    window.addEventListener('looklab-preview-update', onPreviewUpdate);
    return () => window.removeEventListener('looklab-preview-update', onPreviewUpdate);
  }, []);

  useEffect(() => {
    if (spec.branding.accentColor) {
      document.documentElement.style.setProperty('--brand-blue', spec.branding.accentColor);
    }
  }, [spec.branding.accentColor]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const b = await initLookerBridge();
        if (!mounted) return;
        setBridge(b);
        const ctx = await fetchLearnerContext(b, spec.looker);
        if (!mounted) return;
        setLearner(ctx);
        const saved = await loadLearnerProgress(b, ctx.userId, spec.branding.artifactNamespace);
        if (!mounted) return;
        setProgress(saved);
        setWorkflowMode(saved.preferredWorkflowMode);
        if (b.mode === 'extension') {
          void recordPortalHeartbeat(b, saved, spec.branding.artifactNamespace)
            .then((hb) => {
              if (mounted) setProgress((cur) => ({ ...cur, firstOpenedAt: hb.firstOpenedAt, lastSeenAt: hb.lastSeenAt }));
            })
            .catch(() => {});
        }

        for (const [widgetId, widget] of Object.entries(spec.liveWidgets ?? {})) {
          if (widget.kind === 'metric_banner' && (!widget.developerOnly || ctx.canDevelop)) {
            fetchMetricBannerWidget(b, widget)
              .then((res) => {
                if (mounted && res) setMetricBanners((prev) => ({ ...prev, [widgetId]: res }));
              })
              .catch(() => {});
          }
        }
      } catch (err) {
        if (mounted) {
          setInitError(err instanceof Error ? err.message : 'Unable to initialize Looker Extension SDK.');
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [spec]);

  const previewRoleOverride =
    typeof window !== 'undefined' ? window.__LOOKLAB_PREVIEW__?.roleOverride : undefined;

  const effectiveIsDeveloper = useMemo(
    () => resolveEffectiveIsDeveloper(Boolean(learner?.canDevelop), progress.rolePreview, previewRoleOverride),
    [learner?.canDevelop, progress.rolePreview, previewRoleOverride, previewRoleTick]
  );

  const visibleLabs = useMemo(
    () => filterVisibleLabs(spec.labs, effectiveIsDeveloper),
    [spec.labs, effectiveIsDeveloper]
  );

  const isTaskDone = useCallback(
    (taskId: string) => Boolean(progress.completedTasks[taskId] || resultsByTask[taskId]?.passed),
    [progress.completedTasks, resultsByTask]
  );

  const activeLab = useMemo(() => {
    if (activeView === 'home' || activeView === 'guide') return null;
    return visibleLabs.find((l) => l.id === activeView) ?? null;
  }, [activeView, visibleLabs]);

  useEffect(() => {
    if (activeView !== 'home' && activeView !== 'guide' && !activeLab) {
      setActiveView('home');
    }
  }, [activeView, activeLab]);

  const effectiveLayoutMode: LayoutMode =
    progress.preferredLayoutMode ?? activeLab?.layoutMode ?? spec.branding.defaultLayoutMode ?? 'scrolling';

  useEffect(() => {
    if (!activeLab || !bridge || !learner) return;
    const idsToRecord =
      effectiveLayoutMode === 'stepped'
        ? [activeTaskId || activeLab.tasks[0]?.id].filter(Boolean)
        : activeLab.tasks.map((t) => t.id);
    const existing = progress.openedTasks ?? {};
    const missing = idsToRecord.filter((id) => !existing[id]);
    if (missing.length === 0) return;

    const now = new Date().toISOString();
    const nextOpened = { ...existing };
    for (const id of missing) nextOpened[id] = now;
    const updated: PersistedProgress = { ...progress, openedTasks: nextOpened };
    setProgress(updated);
    void saveLearnerProgress(bridge, updated, spec.branding.artifactNamespace).catch(() => {});
  }, [activeLab, activeTaskId, effectiveLayoutMode, bridge, learner, progress, spec.branding.artifactNamespace]);

  const activeLabScore = useMemo(() => {
    if (!activeLab) return null;
    const coreTasks = activeLab.tasks.filter((t) => t.tier !== 'stretch');
    const stretchTasks = activeLab.tasks.filter((t) => t.tier === 'stretch');
    const earned = coreTasks.reduce((s, t) => s + (isTaskDone(t.id) ? t.points : 0), 0);
    const possible = coreTasks.reduce((s, t) => s + t.points, 0);
    const stretchDone = stretchTasks.filter((t) => isTaskDone(t.id)).length;
    const displayBadge = effectiveIsDeveloper
      ? activeLab.badgeText
      : (activeLab.consumerBadgeText ?? activeLab.badgeText);
    return {
      kicker: `${displayBadge} Score`,
      earned,
      possible,
      stretchDone,
      stretchTotal: stretchTasks.length,
    };
  }, [activeLab, effectiveIsDeveloper, isTaskDone]);

  const refreshContext = useCallback(async () => {
    if (!bridge) return;
    try {
      const ctx = await fetchLearnerContext(bridge, spec.looker);
      setLearner(ctx);
    } catch {
      // ignore transient context error
    }
  }, [bridge, spec.looker]);

  const handleToggleRolePreview = async () => {
    if (!learner?.canDevelop) return;
    const nextPreview: RolePreviewMode = progress.rolePreview === 'consumer' ? 'auto' : 'consumer';
    const updated: PersistedProgress = { ...progress, rolePreview: nextPreview };
    setProgress(updated);
    if (nextPreview === 'consumer' && activeLab?.requiresDeveloper) {
      setActiveView('home');
    }
    if (bridge) {
      await saveLearnerProgress(bridge, updated, spec.branding.artifactNamespace);
    }
  };

  const handleModeChange = async (mode: WorkflowMode) => {
    setWorkflowMode(mode);
    if (!bridge) return;
    const updated: PersistedProgress = { ...progress, preferredWorkflowMode: mode };
    setProgress(updated);
    await saveLearnerProgress(bridge, updated, spec.branding.artifactNamespace);
  };

  const handleToggleTheme = async () => {
    const nextTheme: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    const updated: PersistedProgress = { ...progress, preferredTheme: nextTheme };
    setProgress(updated);
    if (bridge) {
      await saveLearnerProgress(bridge, updated, spec.branding.artifactNamespace);
    }
  };

  const handleLayoutModeChange = async (mode: LayoutMode) => {
    const updated: PersistedProgress = { ...progress, preferredLayoutMode: mode };
    setProgress(updated);
    if (bridge) {
      await saveLearnerProgress(bridge, updated, spec.branding.artifactNamespace);
    }
  };

  const handleQuizComplete = async (_quizId: string, result: QuizResultRecord) => {
    const nextQuizzes = { ...(progress.quizResults ?? {}), [_quizId]: result };
    const updated: PersistedProgress = { ...progress, quizResults: nextQuizzes };
    setProgress(updated);
    if (bridge) {
      await saveLearnerProgress(bridge, updated, spec.branding.artifactNamespace);
    }
  };

  const handleSaveTaskFeedback = async (taskId: string, record: TaskFeedbackRecord) => {
    const nextFeedback = { ...(progress.taskFeedback ?? {}), [taskId]: record };
    const updated: PersistedProgress = { ...progress, taskFeedback: nextFeedback };
    setProgress(updated);
    if (bridge) {
      await saveLearnerProgress(bridge, updated, spec.branding.artifactNamespace);
    }
  };

  const handleLoadBenchmarkWidget = useCallback(
    async (widgetId: string) => {
      const widget = spec.liveWidgets?.[widgetId];
      if (!bridge || !widget || widget.kind !== 'benchmark_table' || loadingWidgets[widgetId]) return;
      if (widget.developerOnly && !effectiveIsDeveloper) return;
      setLoadingWidgets((prev) => ({ ...prev, [widgetId]: true }));
      try {
        const data = await fetchBenchmarkTableWidget(bridge, widget);
        setBenchmarkTables((prev) => ({ ...prev, [widgetId]: data }));
      } catch {
        // Fields may not exist in Dev Mode yet.
      } finally {
        setLoadingWidgets((prev) => ({ ...prev, [widgetId]: false }));
      }
    },
    [bridge, effectiveIsDeveloper, loadingWidgets, spec.liveWidgets]
  );

  const handleRunCheck = async (taskId: string) => {
    if (!bridge || !learner) return;
    setRunningTaskIds((prev) => ({ ...prev, [taskId]: true }));
    try {
      const freshLearner = await fetchLearnerContext(bridge, spec.looker).catch(() => learner);
      setLearner(freshLearner);
      const res = await verifyTask(taskId, bridge, freshLearner, {
        spec,
        progress,
        openedAt: progress.openedTasks?.[taskId],
      });
      setResultsByTask((prev) => ({ ...prev, [taskId]: res }));

      const refreshedAfter = await fetchLearnerContext(bridge, spec.looker).catch(() => freshLearner);
      setLearner(refreshedAfter);

      if (res.passed) {
        const nextCompleted = {
          ...progress.completedTasks,
          [taskId]: { passedAt: res.checkedAt, summary: res.summary },
        };
        const updated: PersistedProgress = { ...progress, completedTasks: nextCompleted };
        setProgress(updated);
        await saveLearnerProgress(bridge, updated, spec.branding.artifactNamespace);
      }
    } catch (err) {
      setResultsByTask((prev) => ({
        ...prev,
        [taskId]: {
          passed: false,
          summary: err instanceof Error ? err.message : 'Verification error occurred.',
          subchecks: [
            {
              id: 'error',
              label: 'Looker API Verification',
              passed: false,
              detail: err instanceof Error ? err.message : 'Unexpected API error.',
            },
          ],
          checkedAt: new Date().toISOString(),
        },
      }));
    } finally {
      setRunningTaskIds((prev) => ({ ...prev, [taskId]: false }));
    }
  };

  const handleResetProgress = async () => {
    if (!bridge || !learner) return;
    const clean = createDefaultProgress(learner.userId);
    clean.preferredWorkflowMode = workflowMode;
    clean.rolePreview = progress.rolePreview;
    clean.preferredTheme = progress.preferredTheme;
    clean.preferredLayoutMode = progress.preferredLayoutMode;
    setProgress(clean);
    setResultsByTask({});
    setConfirmReset(false);
    await saveLearnerProgress(bridge, clean, spec.branding.artifactNamespace);
  };

  const openLabAndTask = (labId: LabId, targetTaskId?: string) => {
    const lab = visibleLabs.find((l) => l.id === labId);
    if (!lab) return;
    const taskId = targetTaskId ?? lab.tasks[0]?.id ?? '';
    setActiveView(labId);
    setActiveTaskId(taskId);
    window.setTimeout(() => {
      const el = document.getElementById(`task-${taskId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 60);
  };

  const scrollToTask = (taskId: string) => {
    setActiveTaskId(taskId);
    if (effectiveLayoutMode === 'stepped') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById(`task-${taskId}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const renderBlock = (block: ContentBlock, idx: number) => {
    if ('mode' in block && block.mode && block.mode !== workflowMode) return null;
    if ('audience' in block && block.audience) {
      if (block.audience === 'developer_only' && !effectiveIsDeveloper) return null;
      if (block.audience === 'consumer_only' && effectiveIsDeveloper) return null;
    }

    switch (block.kind) {
      case 'prose':
        return (
          <div key={idx} className="ql-prose">
            {block.title && <h3>{interpolate(block.title)}</h3>}
            {block.paragraphs.map((p, i) => (
              <p key={i}>
                <RichText text={interpolate(p)} />
              </p>
            ))}
          </div>
        );

      case 'diagram':
        return (
          <ConceptDiagramCard
            key={idx}
            diagramId={block.diagramId}
            title={interpolate(block.title)}
            caption={block.caption ? interpolate(block.caption) : undefined}
            customDiagram={spec.diagrams?.[block.diagramId]}
          />
        );

      case 'callout':
        return (
          <div key={idx} className={`ql-callout ${block.tone}`}>
            <div className="ql-callout-title">
              <Sparkles size={15} />
              <span>{interpolate(block.title)}</span>
            </div>
            <p>
              <RichText text={interpolate(block.body)} />
            </p>
            {block.bullets && block.bullets.length > 0 && (
              <ul>
                {block.bullets.map((b, i) => (
                  <li key={i}>
                    <RichText text={interpolate(b)} />
                  </li>
                ))}
              </ul>
            )}
            {block.links && block.links.length > 0 && (
              <div className="ql-links-row inline">
                {block.links.map((item, i) => (
                  <button
                    key={i}
                    type="button"
                    className="ql-action-pill compact"
                    onClick={() => bridge?.openUrl(interpolate(item.href), item.external)}
                  >
                    <span>{interpolate(item.label)}</span>
                    <ExternalLink size={12} />
                  </button>
                ))}
              </div>
            )}
          </div>
        );

      case 'challenge':
        return (
          <ChallengeTaskCard
            key={idx}
            variant={block.variant}
            badgeLabel={interpolate(block.badgeLabel)}
            title={interpolate(block.title)}
            scenario={interpolate(block.scenario)}
            targetFile={interpolate(block.targetFile)}
            targetIdentifiers={block.targetIdentifiers.map((id) => interpolate(id))}
            criteria={block.criteria.map((c) => ({
              tag: interpolate(c.tag),
              requirement: interpolate(c.requirement),
            }))}
            links={block.links?.map((l) => ({
              ...l,
              label: interpolate(l.label),
              href: interpolate(l.href),
            }))}
            tip={block.tip ? interpolate(block.tip) : undefined}
            onCopy={(txt) => bridge?.copyText(txt) ?? Promise.resolve(false)}
            onOpenUrl={(href, external) => bridge?.openUrl(href, external)}
          />
        );

      case 'links':
        return (
          <div key={idx} className="ql-links-row">
            {block.items.map((item, i) => (
              <button
                key={i}
                type="button"
                className="ql-action-pill"
                onClick={() => bridge?.openUrl(interpolate(item.href), item.external)}
              >
                <span>{interpolate(item.label)}</span>
                <ExternalLink size={13} />
              </button>
            ))}
          </div>
        );

      case 'steps':
        return (
          <div key={idx} className="ql-prose ql-steps-wrap">
            {block.title && <h3>{interpolate(block.title)}</h3>}
            <ol className="ql-steps ql-csb-steps">
              {block.items.map((step, i) => (
                <li key={i} className="ql-csb-step-item">
                  <div className="ql-step-body">
                    <div className="ql-step-lead">
                      <RichText text={interpolate(step.lead)} />
                    </div>
                    <div className="ql-step-detail">
                      <RichText text={interpolate(step.detail)} />
                    </div>
                    {step.substeps && step.substeps.length > 0 && (
                      <ul className="ql-step-substeps">
                        {step.substeps.map((sub, si) => (
                          <li key={si}>
                            <RichText text={interpolate(sub)} />
                          </li>
                        ))}
                      </ul>
                    )}
                    {step.fields && step.fields.length > 0 && (
                      <div className="ql-step-fields">
                        {step.fields.map((f, fi) => (
                          <div key={fi} className="ql-step-field-row">
                            <span className="ql-step-field-label">
                              <RichText text={interpolate(f.label)} />
                            </span>
                            <span className="ql-step-field-val">
                              <RichText text={interpolate(f.value)} />
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {step.links && step.links.length > 0 && (
                      <div className="ql-links-row inline">
                        {step.links.map((item, lIdx) => (
                          <button
                            key={lIdx}
                            type="button"
                            className="ql-action-pill compact"
                            onClick={() => bridge?.openUrl(interpolate(item.href), item.external)}
                          >
                            <span>{interpolate(item.label)}</span>
                            <ExternalLink size={12} />
                          </button>
                        ))}
                      </div>
                    )}
                    {step.code && (
                      <CodeSnippetCard
                        title={step.codeLanguage ? `${step.lead} (${step.codeLanguage})` : step.lead}
                        code={interpolate(step.code)}
                        onCopy={(txt) => bridge?.copyText(txt) ?? Promise.resolve(false)}
                      />
                    )}
                    {step.expectedOutcome && (
                      <div className="ql-step-outcome">
                        <CheckCircle2 size={14} color="#137333" style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>
                          <strong>What you should see:</strong> <RichText text={interpolate(step.expectedOutcome)} />
                        </span>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        );

      case 'code':
        return (
          <CodeSnippetCard
            key={idx}
            title={interpolate(block.title)}
            code={interpolate(block.code)}
            copyLabel={block.copyLabel}
            onCopy={(txt) => bridge?.copyText(txt) ?? Promise.resolve(false)}
          />
        );

      case 'table':
        return (
          <div key={idx} className="ql-prose">
            {block.title && <h3>{interpolate(block.title)}</h3>}
            <div className="ql-table-wrap">
              <table className="ql-table">
                <thead>
                  <tr>
                    {block.headers.map((h, i) => (
                      <th key={i}>
                        <RichText text={interpolate(h)} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((r, ri) => (
                    <tr key={ri}>
                      {r.map((cell, ci) => (
                        <td key={ci}>
                          <RichText text={interpolate(cell)} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );

      case 'fill_code':
        return (
          <FillCodeCard
            key={idx}
            title={interpolate(block.title)}
            language={block.language}
            template={interpolate(block.template)}
            blanks={block.blanks}
            copyLabel={block.copyLabel}
            helperText={block.helperText ? interpolate(block.helperText) : undefined}
            onCopy={(txt) => bridge?.copyText(txt) ?? Promise.resolve(false)}
          />
        );

      case 'quiz':
        return (
          <QuizCard
            key={idx}
            quizId={block.quizId}
            title={interpolate(block.title)}
            subtitle={block.subtitle ? interpolate(block.subtitle) : undefined}
            difficulty={block.difficulty}
            passingScorePct={block.passingScorePct}
            questions={block.questions.map((q) => ({
              ...q,
              prompt: interpolate(q.prompt),
              options: q.options.map((o) => interpolate(o)),
              hint: q.hint ? interpolate(q.hint) : undefined,
              explanation: interpolate(q.explanation),
              sourceTitle: q.sourceTitle ? interpolate(q.sourceTitle) : undefined,
              sourceUrl: q.sourceUrl ? interpolate(q.sourceUrl) : undefined,
            }))}
            savedResult={progress.quizResults?.[block.quizId]}
            onComplete={handleQuizComplete}
            onOpenUrl={(href, external) => bridge?.openUrl(href, external)}
          />
        );

      case 'video_cards':
        return (
          <div key={idx} className="ql-video-section">
            {block.title && <h3 className="ql-subblock-title">{interpolate(block.title)}</h3>}
            <div className="ql-video-grid">
              {block.items.map((item, vIdx) => {
                const safeUrl = interpolate(item.url);
                const isHttps = safeUrl.startsWith('https://');
                const isCopied = copiedVideoUrl === safeUrl;
                return (
                  <div key={vIdx} className="ql-video-card">
                    <div className="ql-video-thumb">
                      <span className="ql-video-play-badge" aria-hidden="true">
                        <Play size={16} />
                      </span>
                      {item.badge && <span className="ql-video-badge">{interpolate(item.badge)}</span>}
                      {item.duration && <span className="ql-video-duration">{item.duration}</span>}
                    </div>
                    <div className="ql-video-body">
                      <div className="ql-video-title">{interpolate(item.title)}</div>
                      {item.description && <p className="ql-video-desc">{interpolate(item.description)}</p>}
                      <div className="ql-video-actions">
                        {isHttps && (
                          <button
                            type="button"
                            className="ql-action-pill compact"
                            onClick={() => bridge?.openUrl(safeUrl, true)}
                          >
                            <span>Watch video</span>
                            <ExternalLink size={11} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="ql-link-btn"
                          onClick={async () => {
                            const ok = await (bridge?.copyText(safeUrl) ?? Promise.resolve(false));
                            if (ok) {
                              setCopiedVideoUrl(safeUrl);
                              window.setTimeout(() => setCopiedVideoUrl((cur) => (cur === safeUrl ? null : cur)), 1600);
                            }
                          }}
                        >
                          {isCopied ? 'Link copied!' : 'Copy link'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );

      case 'glossary':
        return (
          <div key={idx} className="ql-glossary-section">
            <div className="ql-glossary-eyebrow">{interpolate(block.title || 'Key Terms')}</div>
            <div className="ql-glossary-grid">
              {block.items.map((item, gIdx) => (
                <div key={gIdx} className="ql-glossary-card">
                  <div className="ql-glossary-term">{interpolate(item.term)}</div>
                  <div className="ql-glossary-def">
                    <RichText text={interpolate(item.definition)} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        );

      case 'official_source':
        return (
          <div key={idx} className="ql-official-source">
            <span className="ql-official-source-label">
              <FileText size={13} />
              <span>{interpolate(block.title || 'Official Looker documentation')}:</span>
            </span>
            <div className="ql-links-row inline" style={{ margin: 0 }}>
              {block.links.map((item, sIdx) => (
                <button
                  key={sIdx}
                  type="button"
                  className="ql-action-pill compact"
                  onClick={() => bridge?.openUrl(interpolate(item.href), item.external ?? true)}
                >
                  <span>{interpolate(item.label)}</span>
                  <ExternalLink size={11} />
                </button>
              ))}
            </div>
          </div>
        );

      case 'live_widget': {
        const widget = spec.liveWidgets?.[block.widgetId];
        if (!widget) return null;
        if (widget.developerOnly && !effectiveIsDeveloper) return null;

        if (widget.kind === 'metric_banner') {
          const data = metricBanners[block.widgetId];
          const prefix = widget.currencyPrefix ?? '$';
          return (
            <div key={idx} className="ql-live-box">
              <div className="ql-live-box-header">
                <div className="ql-live-box-title">
                  <Sparkles size={15} color="var(--brand-blue)" />
                  <span>{interpolate(widget.title)}</span>
                </div>
                <span className="ql-live-box-tag">Auto-queried live</span>
              </div>
              <div className="ql-metric-grid">
                <div className="ql-metric-card">
                  <div className="ql-metric-label">{widget.totalLabel}</div>
                  <div className="ql-metric-value">
                    {data ? `${prefix}${Math.round(data.totalAmount).toLocaleString()}` : 'Loading...'}
                  </div>
                </div>
                <div className="ql-metric-card">
                  <div className="ql-metric-label">{widget.excludedLabel}</div>
                  <div className="ql-metric-value danger">
                    {data ? `${prefix}${Math.round(data.excludedAmount).toLocaleString()}` : 'Loading...'}
                  </div>
                </div>
                <div className="ql-metric-card">
                  <div className="ql-metric-label">{widget.shareLabel}</div>
                  <div className="ql-metric-value danger">
                    {data ? `${data.excludedSharePct.toFixed(1)}%` : 'Loading...'}
                  </div>
                </div>
              </div>
            </div>
          );
        }

        if (widget.kind === 'benchmark_table') {
          const sectionRows = benchmarkTables[block.widgetId];
          const isLoading = Boolean(loadingWidgets[block.widgetId]);
          return (
            <div key={idx} className="ql-live-box">
              <div className="ql-live-box-header">
                <div className="ql-live-box-title">
                  <Award size={15} color="#137333" />
                  <span>{interpolate(widget.title)}</span>
                </div>
                <button
                  type="button"
                  className="ql-link-btn"
                  disabled={isLoading}
                  onClick={() => handleLoadBenchmarkWidget(block.widgetId)}
                >
                  {isLoading ? 'Querying Live...' : widget.buttonLabel}
                </button>
              </div>
              {!sectionRows ? (
                <p style={{ margin: 0, fontSize: 12.5, color: '#475569' }}>{interpolate(widget.emptyHint)}</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {widget.sections.map((sec, sIdx) => {
                    const rows = sectionRows[sIdx] ?? [];
                    if (rows.length === 0) return null;
                    return (
                      <div key={sIdx} className="ql-table-wrap" style={{ margin: 0 }}>
                        <table className="ql-table">
                          <thead>
                            <tr>
                              {sec.columns.map((col, cIdx) => (
                                <th key={cIdx}>{col.label}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((r, rIdx) => (
                              <tr key={rIdx}>
                                {sec.columns.map((col, cIdx) => (
                                  <td key={cIdx}>{formatCellValue(r[col.field], col.format)}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }
        return null;
      }
    }
  };

  if (initError) {
    return (
      <div style={{ maxWidth: 680, margin: '64px auto', padding: 24 }}>
        <div className="ql-callout warning">
          <div className="ql-callout-title">Looker Extension Host Connection Required</div>
          <p>{initError}</p>
          <p>
            Open this portal inside Looker at{' '}
            <code>
              /extensions/{spec.looker.projectId}::{spec.looker.applicationName ?? 'lab_companion'}
            </code>{' '}
            or via the LookLab Local Preview Server.
          </p>
        </div>
      </div>
    );
  }

  if (!learner) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          height: '100vh',
          color: '#475569',
        }}
      >
        <Loader2 size={20} className="ql-spin" />
        <span>Connecting to Looker session &amp; loading your lab progress...</span>
      </div>
    );
  }

  const consumerNavLabs = effectiveIsDeveloper ? visibleLabs.filter((l) => l.track === 'consumer') : visibleLabs;
  const developerNavLabs = effectiveIsDeveloper ? visibleLabs.filter((l) => l.track === 'developer') : [];
  const firstVisibleLab = visibleLabs[0];

  const renderSidebarLabButton = (lab: LabDefinitionSpec) => {
    const coreTasks = lab.tasks.filter((t) => t.tier !== 'stretch');
    const labEarned = coreTasks.reduce((s, t) => s + (isTaskDone(t.id) ? t.points : 0), 0);
    const labTotal = coreTasks.reduce((s, t) => s + t.points, 0);
    const isActive = activeView === lab.id;
    const isChallenge = lab.tier === 'challenge';
    return (
      <button
        key={lab.id}
        type="button"
        className={`ql-portal-nav-btn ${isActive ? 'active' : ''}`}
        onClick={() => openLabAndTask(lab.id)}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {isChallenge ? <Zap size={14} style={{ flexShrink: 0 }} /> : <BookOpen size={14} style={{ flexShrink: 0 }} />}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lab.shortTitle}</span>
        </span>
        <span className={`ql-nav-pill ${labEarned >= labTotal && labTotal > 0 ? 'complete' : ''}`}>
          {labEarned}/{labTotal}
        </span>
      </button>
    );
  };

  return (
    <div className="ql-shell" data-theme={theme}>
      <aside className="ql-sidebar">
        <button type="button" className="ql-brand-row" onClick={() => setActiveView('home')}>
          <div className="ql-brand-badge">
            <BookOpen size={18} />
          </div>
          <div>
            <div className="ql-brand-title">{spec.branding.portalTitle}</div>
            <div className="ql-brand-sub">{spec.branding.portalSubtitle}</div>
          </div>
        </button>

        {activeLabScore && (
          <div className="ql-score-card">
            <div className="ql-score-top">
              <div>
                <div className="ql-score-kicker">{activeLabScore.kicker}</div>
                <div className="ql-score-num">
                  {activeLabScore.earned} <span>/ {activeLabScore.possible} pts</span>
                </div>
              </div>
              <div className="ql-timer">
                <Clock size={12} />
                <span>{formatTimer(elapsedSeconds)}</span>
              </div>
            </div>
            <div className="ql-progress-track">
              <div
                className={`ql-progress-fill ${activeLabScore.earned >= activeLabScore.possible && activeLabScore.possible > 0 ? 'complete' : ''}`}
                style={{
                  width: `${activeLabScore.possible > 0 ? Math.min(100, Math.round((activeLabScore.earned / activeLabScore.possible) * 100)) : 0}%`,
                }}
              />
            </div>
            {activeLabScore.stretchTotal > 0 && (
              <div className="ql-score-stretch-line">
                <Zap size={12} color="#7c3aed" />
                <span>
                  Stretch Badges: {activeLabScore.stretchDone} / {activeLabScore.stretchTotal} (optional)
                </span>
              </div>
            )}
          </div>
        )}

        <div className="ql-env-box">
          <div className="ql-env-row">
            <span className="ql-env-label">Learner</span>
            <span className="ql-env-value">{learner.displayName}</span>
          </div>
          {effectiveIsDeveloper && (
            <>
              <div className="ql-env-row">
                <span className="ql-env-label">Workspace</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className={`ql-pill ${learner.workspaceId === 'dev' ? 'dev' : 'prod'}`}>
                    {learner.workspaceId === 'dev' ? 'DEV' : 'PROD'}
                  </span>
                  <button type="button" className="ql-link-btn" onClick={refreshContext} title="Refresh workspace">
                    <RefreshCw size={12} />
                  </button>
                </div>
              </div>
              <div className="ql-env-row">
                <span className="ql-env-label">Git Branch</span>
                <span className="ql-env-value" style={{ fontFamily: 'monospace', fontSize: 11.5 }}>
                  <GitBranch size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                  {learner.gitBranch || 'production'}
                </span>
              </div>
            </>
          )}
          <div className="ql-env-row">
            <span className="ql-env-label">Personal Folder</span>
            <button
              type="button"
              className="ql-link-btn"
              onClick={() => bridge?.openUrl(`/folders/${learner.personalFolderId}`)}
            >
              #{learner.personalFolderId || '—'}
            </button>
          </div>
          {learner.canDevelop && !previewRoleOverride && (
            <div className="ql-env-row" style={{ paddingTop: 6, borderTop: '1px solid #e2e8f0', marginTop: 4 }}>
              <span className="ql-env-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Eye size={11} />
                <span>View Mode</span>
              </span>
              <button
                type="button"
                className="ql-link-btn"
                onClick={handleToggleRolePreview}
                title="Preview the portal as a non-developer Business Consumer"
              >
                {effectiveIsDeveloper ? 'Preview Consumer UI' : 'Exit Consumer Preview'}
              </button>
            </div>
          )}
        </div>

        <nav className="ql-portal-nav" aria-label="Portal Navigation">
          <button
            type="button"
            className={`ql-portal-nav-btn ${activeView === 'home' ? 'active' : ''}`}
            onClick={() => setActiveView('home')}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Home size={15} />
              <span>Lab Overview</span>
            </span>
          </button>

          <button
            type="button"
            className={`ql-portal-nav-btn ${activeView === 'guide' ? 'active' : ''}`}
            onClick={() => setActiveView('guide')}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Compass size={15} />
              <span>How These Labs Work</span>
            </span>
          </button>

          {consumerNavLabs.length > 0 && (
            <>
              <div className="ql-sidebar-section-label">
                {effectiveIsDeveloper && developerNavLabs.length > 0 ? 'Morning · Consumers' : 'Labs'}
              </div>
              {consumerNavLabs.map((lab) => renderSidebarLabButton(lab))}
            </>
          )}

          {developerNavLabs.length > 0 && (
            <>
              <div className="ql-sidebar-section-label">Afternoon · Modelers</div>
              {developerNavLabs.map((lab) => renderSidebarLabButton(lab))}
            </>
          )}
        </nav>

        {activeLab && (
          <div className="ql-outline-box">
            <div className="ql-outline-title">
              {effectiveIsDeveloper ? activeLab.badgeText : (activeLab.consumerBadgeText ?? activeLab.badgeText)} Outline
            </div>
            <div className="ql-task-nav">
              {activeLab.tasks.map((t) => {
                const done = isTaskDone(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`ql-task-nav-item ${activeTaskId === t.id ? 'active' : ''}`}
                    onClick={() => scrollToTask(t.id)}
                  >
                    {done ? (
                      <CheckCircle2 size={15} color="#137333" style={{ flexShrink: 0, marginTop: 1 }} />
                    ) : (
                      <Circle size={15} color="#94a3b8" style={{ flexShrink: 0, marginTop: 1 }} />
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>
                        {t.numberLabel}: {interpolate(t.title)}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        {t.durationLabel} · {t.tier === 'stretch' ? 'Optional Bonus' : `${t.points} pts`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="ql-sidebar-footer">
          <button
            type="button"
            className="ql-theme-btn"
            onClick={handleToggleTheme}
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
          >
            {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          {!confirmReset ? (
            <button type="button" className="ql-link-btn" onClick={() => setConfirmReset(true)}>
              <RotateCcw size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              Reset Saved Progress
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
              <span>Clear?</span>
              <button type="button" className="ql-link-btn" style={{ color: '#c5221f' }} onClick={handleResetProgress}>
                Confirm
              </button>
              <button type="button" className="ql-link-btn" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </aside>

      <main className="ql-main">
        {activeView === 'home' && (
          <HomeView
            spec={spec}
            learner={learner}
            effectiveIsDeveloper={effectiveIsDeveloper}
            labs={visibleLabs}
            progress={progress}
            resultsByTask={resultsByTask}
            interpolate={interpolate}
            onOpenGuide={() => setActiveView('guide')}
            onOpenLab={openLabAndTask}
            onOpenUrl={(href, external) => bridge?.openUrl(href, external)}
          />
        )}

        {activeView === 'guide' && (
          <HowItWorksView
            spec={spec}
            learner={learner}
            effectiveIsDeveloper={effectiveIsDeveloper}
            firstLabLabel={
              firstVisibleLab
                ? effectiveIsDeveloper
                  ? firstVisibleLab.badgeText
                  : (firstVisibleLab.consumerBadgeText ?? firstVisibleLab.badgeText)
                : 'Lab 1'
            }
            onBackHome={() => setActiveView('home')}
            onStartFirstLab={() => firstVisibleLab && openLabAndTask(firstVisibleLab.id)}
          />
        )}

        {activeLab && (
          <>
            <div className="ql-breadcrumb-bar">
              <button type="button" className="ql-link-btn" onClick={() => setActiveView('home')}>
                <ArrowLeft size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                Back to Lab Overview
              </button>
              <span style={{ color: '#cbd5e1' }}>·</span>
              <button type="button" className="ql-link-btn" onClick={() => setActiveView('guide')}>
                How These Labs Work
              </button>
            </div>

            <header className="ql-hero">
              <div className="ql-hero-meta">
                <span className={`ql-badge ${activeLab.tier === 'challenge' ? 'amber' : ''}`}>
                  {activeLab.tier === 'challenge' ? <Zap size={12} /> : <BookOpen size={12} />}
                  <span>
                    {effectiveIsDeveloper ? activeLab.badgeText : (activeLab.consumerBadgeText ?? activeLab.badgeText)}
                  </span>
                </span>
                <span className="ql-badge" style={{ background: '#f1f5f9', color: '#334155' }}>
                  <Clock size={12} />
                  <span>{activeLab.durationLabel}</span>
                </span>
                <span className="ql-badge" style={{ background: '#e6f4ea', color: '#137333' }}>
                  <span>
                    {effectiveIsDeveloper
                      ? activeLab.personaLabel
                      : (activeLab.consumerPersonaLabel ?? activeLab.personaLabel)}
                  </span>
                </span>
              </div>
              <h1>{interpolate(effectiveIsDeveloper ? activeLab.title : (activeLab.consumerTitle ?? activeLab.title))}</h1>
              <p>
                {interpolate(
                  effectiveIsDeveloper ? activeLab.subtitle : (activeLab.consumerSubtitle ?? activeLab.subtitle)
                )}
              </p>

              <div className="ql-hero-controls">
                {spec.branding.authoringTracks?.enabled &&
                  activeLab.tasks.some((t) => t.supportsWorkflowToggle) && (
                    <div className="ql-mode-bar">
                      <span className="ql-mode-label">Authoring Track:</span>
                      <div className="ql-segmented" role="tablist" aria-label="LookML Authoring Track">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={workflowMode === 'web_ide'}
                          className={workflowMode === 'web_ide' ? 'active' : ''}
                          onClick={() => handleModeChange('web_ide')}
                        >
                          <Code2 size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                          {spec.branding.authoringTracks.primaryLabel}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={workflowMode === 'antigravity_cli'}
                          className={workflowMode === 'antigravity_cli' ? 'active' : ''}
                          onClick={() => handleModeChange('antigravity_cli')}
                        >
                          <Terminal size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                          {spec.branding.authoringTracks.secondaryLabel}
                        </button>
                      </div>
                    </div>
                  )}

                {activeLab.tasks.length > 1 && (
                  <div className="ql-mode-bar layout-only">
                    <span className="ql-mode-label">View:</span>
                    <div className="ql-segmented" role="tablist" aria-label="Lab Layout Mode">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveLayoutMode === 'stepped'}
                        className={effectiveLayoutMode === 'stepped' ? 'active' : ''}
                        onClick={() => handleLayoutModeChange('stepped')}
                      >
                        <Columns size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                        Focused Step
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveLayoutMode === 'scrolling'}
                        className={effectiveLayoutMode === 'scrolling' ? 'active' : ''}
                        onClick={() => handleLayoutModeChange('scrolling')}
                      >
                        <List size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                        All Tasks
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </header>

            {(() => {
              const allLabTasks = activeLab.tasks;
              const coreTasks = allLabTasks.filter((t) => t.tier !== 'stretch');
              const stretchTasks = allLabTasks.filter((t) => t.tier === 'stretch');
              const findRefresher = (refId?: string) => {
                if (!refId) return null;
                for (const l of visibleLabs) {
                  const found = l.tasks.find((t) => t.id === refId);
                  if (found) return { lab: l, task: found };
                }
                return null;
              };

              const renderTaskCard = (task: (typeof activeLab.tasks)[number]) => {
                const latestRes = resultsByTask[task.id];
                const isPersisted = Boolean(progress.completedTasks[task.id]);
                const isStretch = task.tier === 'stretch';
                const refresher = findRefresher(task.refresherTaskId);
                return (
                  <section
                    key={task.id}
                    id={`task-${task.id}`}
                    className={`ql-task-card ${isStretch ? 'stretch' : ''} ${isPersisted ? 'verified' : ''}`}
                  >
                    <div className="ql-task-header">
                      <div>
                        <div className="ql-task-num">
                          {task.numberLabel} · {task.durationLabel}
                          {task.stepKind === 'reading' ? ' · Concept Reading' : ''}
                          {isStretch ? ' · Optional Stretch Challenge' : ''}
                        </div>
                        <h2 className="ql-task-title">{interpolate(task.title)}</h2>
                        <p className="ql-task-obj">
                          <RichText text={interpolate(task.objective)} />
                        </p>
                        {refresher && (
                          <div className="ql-refresher-row">
                            <span>Optional refresher:</span>
                            <button
                              type="button"
                              className="ql-link-btn"
                              onClick={() => openLabAndTask(refresher.lab.id, refresher.task.id)}
                            >
                              {refresher.task.numberLabel}: {interpolate(refresher.task.title)}
                            </button>
                          </div>
                        )}
                      </div>
                      <span className={`ql-task-pts ${isStretch ? 'stretch' : ''}`}>
                        {isStretch ? 'Bonus Badge' : `${task.points} pts`}
                      </span>
                    </div>

                    {task.blocks.map((block, idx) => renderBlock(block, idx))}

                    <CheckpointCard
                      title={interpolate(task.checkpoint.title)}
                      hint={interpolate(task.checkpoint.hint)}
                      points={task.points}
                      isStretch={isStretch}
                      isPersistedComplete={isPersisted}
                      isRunning={Boolean(runningTaskIds[task.id])}
                      latestResult={latestRes}
                      previewCriteria={getTaskPreviewCriteria(task.id)}
                      onRunCheck={() => handleRunCheck(task.id)}
                      onOpenUrl={(href, external) => bridge?.openUrl(href, external)}
                    />

                    <TaskFeedbackBar
                      taskId={task.id}
                      feedback={progress.taskFeedback?.[task.id]}
                      onSave={handleSaveTaskFeedback}
                    />
                  </section>
                );
              };

              if (effectiveLayoutMode === 'stepped') {
                const currentIdx = Math.max(
                  0,
                  allLabTasks.findIndex((t) => t.id === activeTaskId)
                );
                const currentTask = allLabTasks[currentIdx] ?? allLabTasks[0];
                const prevTask = currentIdx > 0 ? allLabTasks[currentIdx - 1] : null;
                const nextTask = currentIdx < allLabTasks.length - 1 ? allLabTasks[currentIdx + 1] : null;

                return (
                  <>
                    {currentTask && renderTaskCard(currentTask)}
                    {allLabTasks.length > 1 && (
                      <div className="ql-step-nav-bar">
                        <div>
                          {prevTask && (
                            <button
                              type="button"
                              className="ql-secondary-btn"
                              onClick={() => scrollToTask(prevTask.id)}
                            >
                              <ArrowLeft size={14} />
                              <span>
                                Previous: {prevTask.numberLabel}
                              </span>
                            </button>
                          )}
                        </div>
                        <span className="ql-step-nav-counter">
                          Step {currentIdx + 1} of {allLabTasks.length}
                        </span>
                        <div>
                          {nextTask && (
                            <button
                              type="button"
                              className="ql-check-btn"
                              onClick={() => scrollToTask(nextTask.id)}
                            >
                              <span>
                                Next: {interpolate(nextTask.title)}
                              </span>
                              <ArrowRight size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                );
              }

              return (
                <>
                  {coreTasks.map((t) => renderTaskCard(t))}
                  {stretchTasks.length > 0 && (
                    <div className="ql-stretch-divider">
                      <div className="ql-stretch-divider-badge">
                        <Zap size={14} />
                        <span>Optional Stretch Challenges · Bonus Badges</span>
                      </div>
                      <p>
                        Finished the 100-point core track early? Push your skills further below — every stretch
                        challenge runs live Looker API verification without affecting your 100/100 lab completion score.
                      </p>
                    </div>
                  )}
                  {stretchTasks.map((t) => renderTaskCard(t))}
                </>
              );
            })()}
          </>
        )}
      </main>
    </div>
  );
};
