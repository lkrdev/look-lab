import React, { useState } from 'react';
import { Check, CheckSquare, Compass, Copy, ExternalLink, FileCode2, Lightbulb, Square, Zap } from 'lucide-react';
import type { ActionLink } from '../types';
import { RichText } from './RichText';

interface ChallengeTaskCardProps {
  variant?: 'code' | 'hands_on';
  badgeLabel: string;
  title: string;
  scenario: string;
  targetFile: string;
  targetIdentifiers: string[];
  criteria: Array<{
    tag: string;
    requirement: string;
  }>;
  links?: ActionLink[];
  tip?: string;
  onCopy: (text: string) => Promise<boolean>;
  onOpenUrl?: (href: string, external?: boolean) => void;
}

export const ChallengeTaskCard: React.FC<ChallengeTaskCardProps> = ({
  variant = 'code',
  badgeLabel,
  title,
  scenario,
  targetFile,
  targetIdentifiers,
  criteria,
  links,
  tip,
  onCopy,
  onOpenUrl,
}) => {
  const [checkedCriteria, setCheckedCriteria] = useState<Record<number, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isHandsOn = variant === 'hands_on';

  const toggleCriterion = (idx: number) => {
    setCheckedCriteria((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const handleCopyIdentifier = async (ident: string) => {
    const ok = await onCopy(ident);
    if (ok) {
      setCopiedId(ident);
      window.setTimeout(() => setCopiedId((cur) => (cur === ident ? null : cur)), 1600);
    }
  };

  const completedCount = Object.values(checkedCriteria).filter(Boolean).length;

  return (
    <div className="ql-challenge-card">
      <div className="ql-challenge-header">
        <div className="ql-challenge-header-left">
          <span className="ql-challenge-badge">
            <Zap size={13} />
            <span>{badgeLabel}</span>
          </span>
          <h3 className="ql-challenge-title">{title}</h3>
        </div>
        <span className="ql-challenge-status-pill">
          {isHandsOn ? 'Hands-On Exercise' : 'Hands-On Coding Task'} · {completedCount}/{criteria.length} Self-Checked
        </span>
      </div>

      <div className="ql-challenge-spec-bar">
        <div className="ql-challenge-spec-group">
          <span className="ql-challenge-spec-label">{isHandsOn ? 'Workspace:' : 'Target File:'}</span>
          <span className="ql-challenge-file-chip">
            {isHandsOn ? <Compass size={13} /> : <FileCode2 size={13} />}
            <span>{targetFile}</span>
          </span>
        </div>
        {targetIdentifiers.length > 0 && (
          <div className="ql-challenge-spec-group">
            <span className="ql-challenge-spec-label">
              {isHandsOn ? 'Key Controls & Fields:' : 'Required Field Identifier(s):'}
            </span>
            <div className="ql-challenge-ident-list">
              {targetIdentifiers.map((ident) =>
                isHandsOn ? (
                  <span key={ident} className="ql-challenge-static-chip">
                    {ident}
                  </span>
                ) : (
                  <button
                    key={ident}
                    type="button"
                    className="ql-challenge-ident-chip"
                    title="Click to copy exact field identifier"
                    onClick={() => handleCopyIdentifier(ident)}
                  >
                    <code>{ident}</code>
                    {copiedId === ident ? <Check size={12} color="#137333" /> : <Copy size={12} />}
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </div>

      <div className="ql-challenge-body">
        <p className="ql-challenge-scenario">
          <RichText text={scenario} />
        </p>

        <div className="ql-challenge-criteria-heading">
          Acceptance Criteria (click rows to check off before running Check My Progress):
        </div>
        <div className="ql-challenge-criteria-list">
          {criteria.map((c, idx) => {
            const isChecked = Boolean(checkedCriteria[idx]);
            return (
              <button
                key={idx}
                type="button"
                className={`ql-challenge-criterion ${isChecked ? 'checked' : ''}`}
                onClick={() => toggleCriterion(idx)}
              >
                <span className="ql-challenge-checkbox">
                  {isChecked ? <CheckSquare size={16} color="#137333" /> : <Square size={16} color="#64748b" />}
                </span>
                <div className="ql-challenge-criterion-content">
                  <span className="ql-challenge-tag">{c.tag}</span>
                  <span className="ql-challenge-req">
                    <RichText text={c.requirement} />
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {links && links.length > 0 && onOpenUrl && (
          <div className="ql-links-row inline">
            {links.map((link, idx) => (
              <button
                key={idx}
                type="button"
                className="ql-action-pill compact"
                onClick={() => onOpenUrl(link.href, link.external)}
              >
                <span>{link.label}</span>
                <ExternalLink size={12} />
              </button>
            ))}
          </div>
        )}

        {tip && (
          <div className="ql-challenge-tip">
            <Lightbulb size={15} style={{ flexShrink: 0, marginTop: 2, color: '#b06000' }} />
            <span>
              <RichText text={tip} />
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
