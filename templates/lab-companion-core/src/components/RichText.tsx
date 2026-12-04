import React from 'react';

export interface InlineToken {
  kind: 'text' | 'bold' | 'code';
  value: string;
}

export function tokenizeCodeOnly(input: string): InlineToken[] {
  const src = String(input ?? '');
  if (!src) return [];
  const tokens: InlineToken[] = [];
  const pattern = /(`[^`\n]+?`)/g;
  let lastIdx = 0;
  for (const match of src.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > lastIdx) {
      tokens.push({ kind: 'text', value: src.slice(lastIdx, start) });
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`') && raw.length > 2) {
      tokens.push({ kind: 'code', value: raw.slice(1, -1) });
    } else {
      tokens.push({ kind: 'text', value: raw });
    }
    lastIdx = start + raw.length;
  }
  if (lastIdx < src.length) {
    tokens.push({ kind: 'text', value: src.slice(lastIdx) });
  }
  return tokens;
}

/**
 * Pure-JS safe inline markdown tokenizer supporting **bold UI labels** and `inline code` spans
 * (including inline code nested inside bold spans such as **Personal Folder (`#1000`)**).
 * Produces pure React JSX nodes with zero HTML parsing or unsafe DOM sinks.
 */
export function tokenizeInlineRichText(input: string): InlineToken[] {
  const src = String(input ?? '');
  if (!src) return [];

  const tokens: InlineToken[] = [];
  const pattern = /(\*\*[^*\n]+?\*\*|`[^`\n]+?`)/g;
  let lastIdx = 0;

  for (const match of src.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > lastIdx) {
      tokens.push({ kind: 'text', value: src.slice(lastIdx, start) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**') && raw.length > 4) {
      tokens.push({ kind: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('`') && raw.endsWith('`') && raw.length > 2) {
      tokens.push({ kind: 'code', value: raw.slice(1, -1) });
    } else {
      tokens.push({ kind: 'text', value: raw });
    }
    lastIdx = start + raw.length;
  }

  if (lastIdx < src.length) {
    tokens.push({ kind: 'text', value: src.slice(lastIdx) });
  }

  return tokens;
}

export const RichText: React.FC<{ text: string }> = ({ text }) => {
  const tokens = tokenizeInlineRichText(text);
  return (
    <>
      {tokens.map((tok, i) => {
        if (tok.kind === 'bold') {
          const inner = tokenizeCodeOnly(tok.value);
          return (
            <strong key={i} className="ql-ui-label">
              {inner.map((sub, j) =>
                sub.kind === 'code' ? (
                  <code key={j} className="ql-inline-chip">
                    {sub.value}
                  </code>
                ) : (
                  <React.Fragment key={j}>{sub.value}</React.Fragment>
                )
              )}
            </strong>
          );
        }
        if (tok.kind === 'code') {
          return (
            <code key={i} className="ql-inline-chip">
              {tok.value}
            </code>
          );
        }
        return <React.Fragment key={i}>{tok.value}</React.Fragment>;
      })}
    </>
  );
};
