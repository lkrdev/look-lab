import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  ExternalLink,
  HelpCircle,
  Loader2,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { CheckpointCriterionPreview, VerificationResult } from '../types';
import { RichText } from './RichText';

export type CheckpointVisualState = 'untested' | 'passed' | 'failed' | 'recheck_failed_points_kept';

export function resolveCheckpointVisualState(
  isPersistedComplete: boolean,
  latestResult?: VerificationResult
): CheckpointVisualState {
  if (latestResult) {
    if (latestResult.passed) return 'passed';
    return isPersistedComplete ? 'recheck_failed_points_kept' : 'failed';
  }
  return isPersistedComplete ? 'passed' : 'untested';
}

function formatCheckedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

interface CheckpointCardProps {
  title: string;
  hint: string;
  points: number;
  isStretch?: boolean;
  isPersistedComplete: boolean;
  isRunning: boolean;
  latestResult?: VerificationResult;
  previewCriteria?: CheckpointCriterionPreview[];
  onRunCheck: () => void;
  onOpenUrl?: (href: string, external?: boolean) => void;
}

export const CheckpointCard: React.FC<CheckpointCardProps> = ({
  title,
  hint,
  points,
  isStretch = false,
  isPersistedComplete,
  isRunning,
  latestResult,
  previewCriteria = [],
  onRunCheck,
  onOpenUrl,
}) => {
  const [expandedHints, setExpandedHints] = useState<Record<string, boolean>>({});
  const visualState = resolveCheckpointVisualState(isPersistedComplete, latestResult);
  const isPassed = visualState === 'passed';
  const isRecheckWarning = visualState === 'recheck_failed_points_kept';
  const stateClass = isPassed ? 'passed' : visualState === 'untested' ? '' : 'failed';
  const rewardLabel = isStretch ? 'Bonus Badge' : `${points} pts`;

  const previewById = useMemo(() => {
    const m = new Map<string, CheckpointCriterionPreview>();
    for (const c of previewCriteria) {
      m.set(c.id, c);
    }
    return m;
  }, [previewCriteria]);

  const subchecks = latestResult?.subchecks ?? [];
  const verifiedCount = subchecks.filter((s) => s.passed).length;
  const checkedTime = latestResult?.checkedAt ? formatCheckedTime(latestResult.checkedAt) : '';

  const toggleHint = (id: string) => {
    setExpandedHints((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className={`ql-checkpoint ${stateClass} ${isStretch ? 'stretch' : ''}`}>
      <div className="ql-checkpoint-top">
        <div style={{ flex: 1, minWidth: 240 }}>
          <div className="ql-checkpoint-title">
            {isRecheckWarning ? (
              <AlertTriangle size={17} color="#b06000" />
            ) : (
              <ShieldCheck
                size={17}
                color={isPassed ? '#137333' : visualState === 'failed' ? '#b06000' : isStretch ? '#6b21a8' : '#1a73e8'}
              />
            )}
            <span>{title}</span>
            {isRecheckWarning && (
              <span className="ql-checkpoint-retained-pill">
                Previously Verified · {rewardLabel} Retained
              </span>
            )}
          </div>
          <div className="ql-checkpoint-hint">
            <RichText text={latestResult ? latestResult.summary : hint} />
          </div>
          <div className="ql-checkpoint-receipt">
            {latestResult
              ? `${verifiedCount} of ${subchecks.length} verified${checkedTime ? ` · checked ${checkedTime}` : ''}`
              : 'Verified progress is saved automatically if you stop.'}
          </div>
        </div>
        <button
          type="button"
          className={`ql-check-btn ${isPassed ? 'passed' : isRecheckWarning ? 'warning' : ''}`}
          disabled={isRunning}
          onClick={onRunCheck}
        >
          {isRunning ? (
            <>
              <Loader2 size={15} className="ql-spin" />
              <span>Checking Looker API...</span>
            </>
          ) : isPassed ? (
            <>
              <CheckCircle2 size={15} />
              <span>Verified ({rewardLabel}) — Re-Check</span>
            </>
          ) : isRecheckWarning ? (
            <>
              <RefreshCw size={15} />
              <span>Re-Check Failed — Retry ({rewardLabel} kept)</span>
            </>
          ) : (
            <>
              <PlayCircle size={15} />
              <span>Check My Progress ({rewardLabel})</span>
            </>
          )}
        </button>
      </div>

      {latestResult && subchecks.length > 0 && (
        <div className="ql-subchecks">
          {subchecks.map((sc) => {
            const fallbackPreview = previewById.get(sc.id);
            const showMeWhere = sc.showMeWhere ?? fallbackPreview?.showMeWhere;
            const showMeHref = sc.showMeHref ?? fallbackPreview?.showMeHref;
            const isExpanded = Boolean(expandedHints[sc.id]);
            return (
              <div key={sc.id} className="ql-subcheck-item">
                {sc.passed ? (
                  <CheckCircle2 size={15} color="#137333" style={{ marginTop: 2, flexShrink: 0 }} />
                ) : (
                  <XCircle size={15} color="#c5221f" style={{ marginTop: 2, flexShrink: 0 }} />
                )}
                <div style={{ flex: 1 }}>
                  <div className="ql-subcheck-label-row">
                    <span className="ql-subcheck-label">{sc.label}</span>
                    {showMeWhere && (
                      <button
                        type="button"
                        className="ql-show-where-btn"
                        onClick={() => toggleHint(sc.id)}
                      >
                        <HelpCircle size={12} />
                        <span>{isExpanded ? 'Hide guide' : 'Show me where'}</span>
                      </button>
                    )}
                  </div>
                  {sc.detail && <div className="ql-subcheck-detail">{sc.detail}</div>}
                  {showMeWhere && isExpanded && (
                    <div className="ql-show-where-box">
                      <span>
                        <RichText text={showMeWhere} />
                      </span>
                      {showMeHref && onOpenUrl && (
                        <button
                          type="button"
                          className="ql-action-pill compact"
                          onClick={() => onOpenUrl(showMeHref, showMeHref.startsWith('https://'))}
                        >
                          <span>Open</span>
                          <ExternalLink size={11} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!latestResult && previewCriteria.length > 0 && (
        <div className="ql-subchecks preview">
          {previewCriteria.map((c) => {
            const isExpanded = Boolean(expandedHints[c.id]);
            return (
              <div key={c.id} className="ql-subcheck-item">
                <Circle
                  size={15}
                  color={isPersistedComplete ? '#137333' : '#94a3b8'}
                  style={{ marginTop: 2, flexShrink: 0 }}
                />
                <div style={{ flex: 1 }}>
                  <div className="ql-subcheck-label-row">
                    <span className="ql-subcheck-label">{c.label}</span>
                    {c.showMeWhere && (
                      <button
                        type="button"
                        className="ql-show-where-btn"
                        onClick={() => toggleHint(c.id)}
                      >
                        <HelpCircle size={12} />
                        <span>{isExpanded ? 'Hide guide' : 'Show me where'}</span>
                      </button>
                    )}
                  </div>
                  <div className="ql-subcheck-detail">
                    {isPersistedComplete ? 'Previously verified.' : 'Not checked yet.'}
                  </div>
                  {c.showMeWhere && isExpanded && (
                    <div className="ql-show-where-box">
                      <span>
                        <RichText text={c.showMeWhere} />
                      </span>
                      {c.showMeHref && onOpenUrl && (
                        <button
                          type="button"
                          className="ql-action-pill compact"
                          onClick={() => onOpenUrl(c.showMeHref!, c.showMeHref!.startsWith('https://'))}
                        >
                          <span>Open</span>
                          <ExternalLink size={11} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
