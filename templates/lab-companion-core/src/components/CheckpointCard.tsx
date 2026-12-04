import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, PlayCircle, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import type { VerificationResult } from '../types';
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

interface CheckpointCardProps {
  title: string;
  hint: string;
  points: number;
  isStretch?: boolean;
  isPersistedComplete: boolean;
  isRunning: boolean;
  latestResult?: VerificationResult;
  onRunCheck: () => void;
}

export const CheckpointCard: React.FC<CheckpointCardProps> = ({
  title,
  hint,
  points,
  isStretch = false,
  isPersistedComplete,
  isRunning,
  latestResult,
  onRunCheck,
}) => {
  const visualState = resolveCheckpointVisualState(isPersistedComplete, latestResult);
  const isPassed = visualState === 'passed';
  const isRecheckWarning = visualState === 'recheck_failed_points_kept';
  const stateClass = isPassed ? 'passed' : visualState === 'untested' ? '' : 'failed';
  const rewardLabel = isStretch ? 'Bonus Badge' : `${points} pts`;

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

      {latestResult && latestResult.subchecks.length > 0 && (
        <div className="ql-subchecks">
          {latestResult.subchecks.map((sc) => (
            <div key={sc.id} className="ql-subcheck-item">
              {sc.passed ? (
                <CheckCircle2 size={15} color="#137333" style={{ marginTop: 2, flexShrink: 0 }} />
              ) : (
                <XCircle size={15} color="#c5221f" style={{ marginTop: 2, flexShrink: 0 }} />
              )}
              <div>
                <div className="ql-subcheck-label">{sc.label}</div>
                {sc.detail && <div className="ql-subcheck-detail">{sc.detail}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
