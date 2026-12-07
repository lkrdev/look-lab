import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, HelpCircle } from 'lucide-react';
import type { FillCodeBlankSpec } from '../schema/labSpec';
import { RichText } from './RichText';

interface FillCodeCardProps {
  title: string;
  language: string;
  template: string;
  blanks: FillCodeBlankSpec[];
  copyLabel?: string;
  helperText?: string;
  onCopy: (text: string) => Promise<boolean>;
}

const BLANK_TOKEN_RE = /(\{\{blank:[a-zA-Z0-9_-]+\}\})/g;

export const FillCodeCard: React.FC<FillCodeCardProps> = ({
  title,
  language,
  template,
  blanks,
  copyLabel = 'Copy Completed Code',
  helperText,
  onCopy,
}) => {
  const [values, setValues] = useState<Record<string, string>>({});
  const [showHints, setShowHints] = useState(false);
  const [copied, setCopied] = useState(false);

  const blankMap = useMemo(() => {
    const m = new Map<string, FillCodeBlankSpec>();
    for (const b of blanks) {
      if (b?.id) m.set(b.id, b);
    }
    return m;
  }, [blanks]);

  const tokens = useMemo(() => template.split(BLANK_TOKEN_RE), [template]);

  const filledCount = blanks.filter((b) => String(values[b.id] ?? '').trim().length > 0).length;
  const allFilled = blanks.length > 0 && filledCount === blanks.length;
  const hasAnyHint = blanks.some((b) => Boolean(b.hint));

  const assembledCode = useMemo(() => {
    return template.replace(BLANK_TOKEN_RE, (full) => {
      const id = full.slice('{{blank:'.length, -2);
      const val = String(values[id] ?? '').trim();
      return val || '___';
    });
  }, [template, values]);

  const handleCopy = async () => {
    const ok = await onCopy(assembledCode);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="ql-fill-card">
      <div className="ql-fill-header">
        <div className="ql-fill-title-group">
          <Code2 size={15} className="ql-fill-icon" />
          <span className="ql-fill-title">{title}</span>
          <span className="ql-fill-lang">{language}</span>
          <span className={`ql-fill-progress ${allFilled ? 'complete' : ''}`}>
            {filledCount} of {blanks.length} completed
          </span>
        </div>

        <div className="ql-fill-actions">
          {hasAnyHint && (
            <button
              type="button"
              className="ql-fill-hint-btn"
              onClick={() => setShowHints((s) => !s)}
              aria-expanded={showHints}
            >
              <HelpCircle size={13} />
              <span>{showHints ? 'Hide hints' : 'Hints'}</span>
            </button>
          )}
          <button type="button" className="ql-copy-btn" onClick={handleCopy}>
            {copied ? <Check size={13} color="#4ade80" /> : <Copy size={13} />}
            <span>{copied ? 'Copied!' : copyLabel}</span>
          </button>
        </div>
      </div>

      {helperText && (
        <div className="ql-fill-helper">
          <RichText text={helperText} />
        </div>
      )}

      <pre className="ql-fill-pre">
        <code>
          {tokens.map((part, idx) => {
            if (part.startsWith('{{blank:') && part.endsWith('}}')) {
              const id = part.slice('{{blank:'.length, -2);
              const spec = blankMap.get(id);
              const val = values[id] ?? '';
              const ch = Math.max(spec?.widthCh ?? 10, val.length + 2, (spec?.placeholder?.length ?? 0) + 2);
              return (
                <input
                  key={`${id}-${idx}`}
                  type="text"
                  className={`ql-fill-input ${val.trim() ? 'filled' : ''}`}
                  style={{ width: `${ch}ch` }}
                  value={val}
                  placeholder={spec?.placeholder ?? '...'}
                  aria-label={spec?.label || `Fill in ${id}`}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  onChange={(e) => setValues((prev) => ({ ...prev, [id]: e.target.value }))}
                />
              );
            }
            return <React.Fragment key={idx}>{part}</React.Fragment>;
          })}
        </code>
      </pre>

      {showHints && hasAnyHint && (
        <div className="ql-fill-hints-panel">
          <div className="ql-fill-hints-title">Blank Hints</div>
          <ul>
            {blanks
              .filter((b) => Boolean(b.hint))
              .map((b) => (
                <li key={b.id}>
                  <strong>{b.label || b.id}:</strong> <RichText text={b.hint || ''} />
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
};
