import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Lightbulb,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { QuizQuestionSpec, QuizResultRecord } from '../schema/labSpec';
import { RichText } from './RichText';

interface QuizCardProps {
  quizId: string;
  title: string;
  subtitle?: string;
  difficulty?: 'beginner' | 'intermediate' | 'advanced';
  passingScorePct?: number;
  questions: QuizQuestionSpec[];
  savedResult?: QuizResultRecord;
  onComplete: (quizId: string, result: QuizResultRecord) => void;
  onOpenUrl?: (href: string, external?: boolean) => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const QuizCard: React.FC<QuizCardProps> = ({
  quizId,
  title,
  subtitle,
  difficulty,
  passingScorePct = 80,
  questions,
  savedResult,
  onComplete,
  onOpenUrl,
}) => {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [submittedRecord, setSubmittedRecord] = useState<QuizResultRecord | undefined>(savedResult);

  useEffect(() => {
    if (savedResult) setSubmittedRecord(savedResult);
  }, [savedResult]);

  if (!questions || questions.length === 0) return null;

  const isSingleGate = questions.length === 1;
  const activeQ = questions[Math.min(currentIdx, questions.length - 1)];
  const selectedIdx = answers[activeQ.id];
  const hasAnsweredCurrent = selectedIdx !== undefined;
  const isCurrentCorrect = hasAnsweredCurrent && selectedIdx === activeQ.correctIndex;

  const correctCount = questions.filter((q) => answers[q.id] === q.correctIndex).length;
  const wrongCount = questions.filter((q) => answers[q.id] !== undefined && answers[q.id] !== q.correctIndex).length;
  const answeredCount = Object.keys(answers).length;
  const allAnswered = answeredCount === questions.length;

  const handleSelectOption = (optIdx: number) => {
    if (answers[activeQ.id] !== undefined) return;
    const nextAnswers = { ...answers, [activeQ.id]: optIdx };
    setAnswers(nextAnswers);

    const nextAnsweredCount = Object.keys(nextAnswers).length;
    if (nextAnsweredCount === questions.length) {
      const nextCorrect = questions.filter((q) => nextAnswers[q.id] === q.correctIndex).length;
      const scorePct = Math.round((nextCorrect / questions.length) * 100);
      const passed = scorePct >= passingScorePct;
      const rec: QuizResultRecord = {
        scorePct,
        correctCount: nextCorrect,
        totalCount: questions.length,
        passed,
        completedAt: new Date().toISOString(),
      };
      setSubmittedRecord(rec);
      onComplete(quizId, rec);
    }
  };

  const handleResetQuiz = () => {
    setAnswers({});
    setRevealedHints({});
    setCurrentIdx(0);
  };

  const diffLabel = difficulty ? difficulty.charAt(0).toUpperCase() + difficulty.slice(1) : null;

  return (
    <div className={`ql-quiz-card ${submittedRecord?.passed ? 'passed' : ''}`}>
      <div className="ql-quiz-header">
        <div className="ql-quiz-title-row">
          <Sparkles size={15} className="ql-quiz-sparkle" />
          <span className="ql-quiz-title">{title}</span>
          {diffLabel && <span className={`ql-quiz-diff ${difficulty}`}>{diffLabel}</span>}
          {submittedRecord?.passed && (
            <span className="ql-quiz-passed-pill">
              <CheckCircle2 size={12} />
              <span>Passed ({submittedRecord.scorePct}%)</span>
            </span>
          )}
        </div>

        {!isSingleGate && (
          <div className="ql-quiz-scoreboard">
            <span className="ql-quiz-counter">
              Question {currentIdx + 1} of {questions.length}
            </span>
            <span className="ql-quiz-tally right">{correctCount} right</span>
            <span className="ql-quiz-tally wrong">{wrongCount} wrong</span>
          </div>
        )}
      </div>

      {subtitle && <p className="ql-quiz-subtitle">{subtitle}</p>}

      {!isSingleGate && (
        <div className="ql-quiz-segments" role="tablist" aria-label="Quiz progress">
          {questions.map((q, idx) => {
            const ans = answers[q.id];
            const state = ans === undefined ? '' : ans === q.correctIndex ? 'right' : 'wrong';
            return (
              <button
                key={q.id}
                type="button"
                className={`ql-quiz-seg ${idx === currentIdx ? 'active' : ''} ${state}`}
                onClick={() => setCurrentIdx(idx)}
                title={`Question ${idx + 1}`}
              />
            );
          })}
        </div>
      )}

      <div className="ql-quiz-prompt">
        <RichText text={activeQ.prompt} />
      </div>

      <div className="ql-quiz-options">
        {activeQ.options.map((opt, idx) => {
          const isChosen = selectedIdx === idx;
          const isCorrectOpt = idx === activeQ.correctIndex;
          let cls = 'ql-quiz-option';
          if (hasAnsweredCurrent) {
            if (isCorrectOpt) cls += ' correct';
            else if (isChosen) cls += ' wrong';
          }
          return (
            <button
              key={idx}
              type="button"
              className={cls}
              disabled={hasAnsweredCurrent}
              onClick={() => handleSelectOption(idx)}
            >
              <span className="ql-quiz-letter">{LETTERS[idx] ?? String(idx + 1)}</span>
              <span className="ql-quiz-opt-text">
                <RichText text={opt} />
              </span>
              {hasAnsweredCurrent && isCorrectOpt && <CheckCircle2 size={16} className="ql-quiz-opt-icon ok" />}
              {hasAnsweredCurrent && isChosen && !isCorrectOpt && <XCircle size={16} className="ql-quiz-opt-icon bad" />}
            </button>
          );
        })}
      </div>

      {activeQ.hint && !hasAnsweredCurrent && (
        <div className="ql-quiz-hint-wrap">
          <button
            type="button"
            className="ql-show-where-btn"
            onClick={() => setRevealedHints((prev) => ({ ...prev, [activeQ.id]: !prev[activeQ.id] }))}
          >
            <HelpCircle size={13} />
            <span>{revealedHints[activeQ.id] ? 'Hide hint' : 'Need a hint?'}</span>
          </button>
          {revealedHints[activeQ.id] && (
            <div className="ql-show-where-box">
              <Lightbulb size={14} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <RichText text={activeQ.hint} />
              </span>
            </div>
          )}
        </div>
      )}

      {hasAnsweredCurrent && (
        <div className={`ql-quiz-feedback ${isCurrentCorrect ? 'ok' : 'bad'}`}>
          <div className="ql-quiz-feedback-head">
            {isCurrentCorrect ? (
              <>
                <CheckCircle2 size={15} />
                <span>Correct!</span>
              </>
            ) : (
              <>
                <XCircle size={15} />
                <span>Not quite — review the explanation below</span>
              </>
            )}
          </div>
          <p className="ql-quiz-feedback-body">
            <RichText text={activeQ.explanation} />
          </p>
          <div className="ql-quiz-feedback-footer">
            {activeQ.sourceUrl && onOpenUrl && (
              <button
                type="button"
                className="ql-action-pill compact"
                onClick={() => onOpenUrl(activeQ.sourceUrl!, true)}
              >
                <span>{activeQ.sourceTitle || 'Official Looker documentation'}</span>
                <ExternalLink size={12} />
              </button>
            )}

            {isSingleGate && !isCurrentCorrect && (
              <button type="button" className="ql-secondary-btn compact" onClick={handleResetQuiz}>
                <RotateCcw size={13} />
                <span>Try again</span>
              </button>
            )}

            {!isSingleGate && currentIdx < questions.length - 1 && (
              <button
                type="button"
                className="ql-check-btn compact"
                onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
              >
                <span>Next question</span>
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {!isSingleGate && allAnswered && (
        <div className="ql-quiz-summary-bar">
          <span>
            Final score: <strong>{correctCount}/{questions.length}</strong> ({Math.round((correctCount / questions.length) * 100)}%)
            {Math.round((correctCount / questions.length) * 100) >= passingScorePct
              ? ' — Comprehension check passed!'
              : ` — Score at least ${passingScorePct}% to pass.`}
          </span>
          <button type="button" className="ql-secondary-btn compact" onClick={handleResetQuiz}>
            <RotateCcw size={13} />
            <span>Retake quiz</span>
          </button>
        </div>
      )}
    </div>
  );
};
