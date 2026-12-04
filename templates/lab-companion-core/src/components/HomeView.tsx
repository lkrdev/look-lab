import React from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  Compass,
  ExternalLink,
  FolderKanban,
  GitBranch,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  ConsumerHomeEnvCard,
  LabDefinitionSpec,
  LabId,
  LabProgramSpec,
  LearnerContext,
  PersistedProgress,
  VerificationResult,
} from '../schema/labSpec';

interface HomeViewProps {
  spec: LabProgramSpec;
  learner: LearnerContext;
  effectiveIsDeveloper: boolean;
  labs: LabDefinitionSpec[];
  progress: PersistedProgress;
  resultsByTask: Record<string, VerificationResult>;
  interpolate: (raw: string) => string;
  onOpenGuide: () => void;
  onOpenLab: (labId: LabId, targetTaskId?: string) => void;
  onOpenUrl: (href: string, external?: boolean) => void;
}

function renderCardIcon(icon: ConsumerHomeEnvCard['icon']) {
  switch (icon) {
    case 'board':
      return <Sparkles size={15} color="#1a73e8" />;
    case 'dashboard':
      return <LayoutDashboard size={15} color="#1a73e8" />;
    case 'explore':
      return <Compass size={15} color="#1a73e8" />;
    case 'agent':
      return <MessageSquare size={15} color="#1a73e8" />;
    case 'folder':
    default:
      return <FolderKanban size={15} color="#1a73e8" />;
  }
}

export const HomeView: React.FC<HomeViewProps> = ({
  spec,
  learner,
  effectiveIsDeveloper,
  labs,
  progress,
  resultsByTask,
  interpolate,
  onOpenGuide,
  onOpenLab,
  onOpenUrl,
}) => {
  const isTaskDone = (taskId: string) =>
    Boolean(progress.completedTasks[taskId] || resultsByTask[taskId]?.passed);

  const consumerLabs = effectiveIsDeveloper ? labs.filter((l) => l.track === 'consumer') : labs;
  const developerLabs = effectiveIsDeveloper ? labs.filter((l) => l.track === 'developer') : [];

  const renderLabCard = (lab: LabDefinitionSpec) => {
    const coreTasks = lab.tasks.filter((t) => t.tier !== 'stretch');
    const stretchTasks = lab.tasks.filter((t) => t.tier === 'stretch');
    const labEarned = coreTasks.reduce((s, t) => s + (isTaskDone(t.id) ? t.points : 0), 0);
    const labTotal = coreTasks.reduce((s, t) => s + t.points, 0);
    const labPct = labTotal > 0 ? Math.round((labEarned / labTotal) * 100) : 0;
    const completedCoreCount = coreTasks.filter((t) => isTaskDone(t.id)).length;
    const completedStretchCount = stretchTasks.filter((t) => isTaskDone(t.id)).length;
    const firstIncomplete =
      coreTasks.find((t) => !isTaskDone(t.id)) ??
      stretchTasks.find((t) => !isTaskDone(t.id)) ??
      lab.tasks[0];
    const isChallengeTier = lab.tier === 'challenge';

    const displayBadge = effectiveIsDeveloper ? lab.badgeText : (lab.consumerBadgeText ?? lab.badgeText);
    const displayTitle = effectiveIsDeveloper ? lab.title : (lab.consumerTitle ?? lab.title);
    const displaySubtitle = effectiveIsDeveloper ? lab.subtitle : (lab.consumerSubtitle ?? lab.subtitle);
    const displayPersona = effectiveIsDeveloper ? lab.personaLabel : (lab.consumerPersonaLabel ?? lab.personaLabel);

    const ctaLabel =
      labEarned === 0
        ? `Start ${displayBadge}`
        : labEarned >= labTotal
          ? `Completed — Review ${displayBadge}`
          : `Continue ${displayBadge}`;

    return (
      <article key={lab.id} className={`ql-catalog-card ${isChallengeTier ? 'challenge-tier' : ''}`}>
        <div className="ql-catalog-top">
          <div className="ql-hero-meta" style={{ marginBottom: 8 }}>
            <span className={`ql-badge ${isChallengeTier ? 'amber' : ''}`}>
              {isChallengeTier ? <Zap size={12} /> : <BookOpen size={12} />}
              <span>{displayBadge}</span>
            </span>
            <span className="ql-badge" style={{ background: '#f1f5f9', color: '#334155' }}>
              <Clock size={12} />
              <span>{lab.durationLabel}</span>
            </span>
            <span className="ql-badge" style={{ background: '#e6f4ea', color: '#137333' }}>
              <span>{displayPersona}</span>
            </span>
          </div>

          <h3 className="ql-catalog-title">{interpolate(displayTitle)}</h3>
          <p className="ql-catalog-sub">{interpolate(displaySubtitle)}</p>
        </div>

        <div className="ql-catalog-tasks">
          {coreTasks.map((t) => {
            const done = isTaskDone(t.id);
            return (
              <div key={t.id} className="ql-catalog-task-row">
                {done ? (
                  <CheckCircle2 size={15} color="#137333" style={{ flexShrink: 0, marginTop: 2 }} />
                ) : (
                  <Circle size={15} color="#94a3b8" style={{ flexShrink: 0, marginTop: 2 }} />
                )}
                <span className={done ? 'ql-catalog-task-done' : ''}>
                  <strong>{t.numberLabel}:</strong> {interpolate(t.title)}
                </span>
                <span className="ql-catalog-task-pts">{t.points} pts</span>
              </div>
            );
          })}
          {stretchTasks.length > 0 && (
            <div className="ql-catalog-stretch-divider">
              <span>Optional Stretch Challenges ({completedStretchCount}/{stretchTasks.length} badges)</span>
            </div>
          )}
          {stretchTasks.map((t) => {
            const done = isTaskDone(t.id);
            return (
              <div key={t.id} className="ql-catalog-task-row stretch">
                {done ? (
                  <CheckCircle2 size={15} color="#6b21a8" style={{ flexShrink: 0, marginTop: 2 }} />
                ) : (
                  <Zap size={14} color="#7c3aed" style={{ flexShrink: 0, marginTop: 2 }} />
                )}
                <span className={done ? 'ql-catalog-task-done' : ''}>
                  <strong>{t.numberLabel}:</strong> {interpolate(t.title)}
                </span>
                <span className="ql-catalog-task-pts stretch">Bonus</span>
              </div>
            );
          })}
        </div>

        <div className="ql-catalog-footer">
          <div className="ql-catalog-prog-block">
            <div className="ql-catalog-prog-label">
              <span>
                {completedCoreCount} of {coreTasks.length} core checkpoints
                {stretchTasks.length > 0 ? ` · ${completedStretchCount}/${stretchTasks.length} stretch` : ''}
              </span>
              <strong>
                {labEarned} / {labTotal} pts ({labPct}%)
              </strong>
            </div>
            <div className="ql-progress-track">
              <div
                className={`ql-progress-fill ${labPct === 100 ? 'complete' : ''}`}
                style={{ width: `${labPct}%` }}
              />
            </div>
          </div>
          <div className="ql-catalog-cta-row">
            <button
              type="button"
              className={`ql-check-btn ${labPct === 100 ? 'passed' : ''}`}
              onClick={() => onOpenLab(lab.id, firstIncomplete?.id)}
            >
              <span>{ctaLabel}</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </article>
    );
  };

  const consumerCards: ConsumerHomeEnvCard[] =
    spec.looker.consumerHomeCards && spec.looker.consumerHomeCards.length > 0
      ? spec.looker.consumerHomeCards
      : [
          ...(spec.looker.sharedBoardId
            ? [
                {
                  icon: 'board' as const,
                  title: 'Curated Team Board',
                  codeLabel: `Board #${spec.looker.sharedBoardId}`,
                  linkLabel: 'Open Board',
                  href: `/boards/${spec.looker.sharedBoardId}`,
                },
              ]
            : []),
          ...(spec.looker.sharedDashboardId
            ? [
                {
                  icon: 'dashboard' as const,
                  title: 'Certified Dashboard',
                  codeLabel: `Dashboard #${spec.looker.sharedDashboardId}`,
                  linkLabel: 'Open Dashboard',
                  href: `/dashboards/${spec.looker.sharedDashboardId}`,
                },
              ]
            : [
                {
                  icon: 'explore' as const,
                  title: 'Primary Explore',
                  codeLabel: `${spec.looker.modelName}/${spec.looker.exploreName}`,
                  linkLabel: 'Open Explore',
                  href: `/explore/${spec.looker.modelName}/${spec.looker.exploreName}`,
                },
              ]),
          {
            icon: 'folder' as const,
            title: 'Personal Sandbox Folder',
            codeLabel: `#{{personalFolderId}}`,
            linkLabel: 'Open Folder',
            href: `/folders/{{personalFolderId}}`,
          },
        ];

  return (
    <div className="ql-home">
      <section className="ql-home-hero">
        <div className="ql-home-hero-single">
          <div className="ql-home-eyebrow">
            {effectiveIsDeveloper ? spec.branding.developerHeroEyebrow : spec.branding.consumerHeroEyebrow}
          </div>
          <h1>Welcome, {learner.displayName}</h1>
          <p>{interpolate(effectiveIsDeveloper ? spec.branding.developerHeroIntro : spec.branding.consumerHeroIntro)}</p>
        </div>

        <div className="ql-home-guide-strip">
          <div className="ql-home-guide-left">
            <Compass size={18} color="#1a73e8" style={{ flexShrink: 0 }} />
            <div>
              <strong>First time here?</strong>{' '}
              {effectiveIsDeveloper
                ? 'Read the quick 2-minute orientation on working side-by-side in two browser tabs, Development Mode vs. Production Mode, and checking your progress.'
                : 'Read the quick 2-minute orientation on working side-by-side in two browser tabs, guided steps vs. hands-on exercises, and checking your progress.'}
            </div>
          </div>
          <button type="button" className="ql-secondary-btn" onClick={onOpenGuide}>
            <span>How These Labs Work</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </section>

      {effectiveIsDeveloper ? (
        <section className="ql-home-env-grid">
          <div className="ql-home-env-card">
            <div className="ql-home-env-title">
              <Layers size={15} color="#1a73e8" />
              <span>Looker Development Mode</span>
            </div>
            <div className="ql-home-env-val-row">
              <span className={`ql-pill ${learner.workspaceId === 'dev' ? 'dev' : 'prod'}`}>
                {learner.workspaceId === 'dev' ? 'DEV MODE' : 'PRODUCTION'}
              </span>
              <span style={{ fontSize: 12, color: '#64748b' }}>Toggle in Main menu (☰)</span>
            </div>
          </div>

          <div className="ql-home-env-card">
            <div className="ql-home-env-title">
              <GitBranch size={15} color="#1a73e8" />
              <span>Personal Branch</span>
            </div>
            <div className="ql-home-env-val-row">
              <code className="ql-inline-code" title={learner.gitBranch || 'Created in Developer Track'}>
                {learner.gitBranch || 'Created in Developer Track'}
              </code>
              <button
                type="button"
                className="ql-link-btn nowrap"
                onClick={() => onOpenUrl(`/projects/${spec.looker.projectId}`)}
              >
                <span>Open IDE</span>
                <ExternalLink size={11} />
              </button>
            </div>
          </div>

          <div className="ql-home-env-card">
            <div className="ql-home-env-title">
              <FolderKanban size={15} color="#1a73e8" />
              <span>Personal Sandbox Folder</span>
            </div>
            <div className="ql-home-env-val-row">
              <code className="ql-inline-code">#{learner.personalFolderId || '—'}</code>
              {learner.personalFolderId && (
                <button
                  type="button"
                  className="ql-link-btn nowrap"
                  onClick={() => onOpenUrl(`/folders/${learner.personalFolderId}`)}
                >
                  <span>Open Folder</span>
                  <ExternalLink size={11} />
                </button>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="ql-home-env-grid">
          {consumerCards.map((card, idx) => (
            <div key={idx} className="ql-home-env-card">
              <div className="ql-home-env-title">
                {renderCardIcon(card.icon)}
                <span>{interpolate(card.title)}</span>
              </div>
              <div className="ql-home-env-val-row">
                <code className="ql-inline-code">{interpolate(card.codeLabel)}</code>
                <button
                  type="button"
                  className="ql-link-btn nowrap"
                  onClick={() => onOpenUrl(interpolate(card.href), card.external)}
                >
                  <span>{interpolate(card.linkLabel)}</span>
                  <ExternalLink size={11} />
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {consumerLabs.length > 0 && (
        <>
          <h2 className="ql-section-heading">
            {effectiveIsDeveloper && developerLabs.length > 0
              ? 'Morning Track · Data Consumers & Explorers'
              : 'Hands-On Labs'}
          </h2>
          <div className={consumerLabs.length === 1 ? 'ql-lab-catalog-single' : 'ql-lab-catalog-grid'}>
            {consumerLabs.map((lab) => renderLabCard(lab))}
          </div>
        </>
      )}

      {developerLabs.length > 0 && (
        <>
          <h2 className="ql-section-heading">Afternoon Track · Data Modelers</h2>
          <div className={developerLabs.length === 1 ? 'ql-lab-catalog-single' : 'ql-lab-catalog-grid'}>
            {developerLabs.map((lab) => renderLabCard(lab))}
          </div>
        </>
      )}
    </div>
  );
};
