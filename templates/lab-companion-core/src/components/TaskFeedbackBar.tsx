import React, { useEffect, useState } from 'react';
import { Check, MessageSquare, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { TaskFeedbackRecord } from '../schema/labSpec';

interface TaskFeedbackBarProps {
  taskId: string;
  feedback?: TaskFeedbackRecord;
  onSave: (taskId: string, record: TaskFeedbackRecord) => void;
}

export const TaskFeedbackBar: React.FC<TaskFeedbackBarProps> = ({ taskId, feedback, onSave }) => {
  const [rating, setRating] = useState<'up' | 'down' | null>(feedback?.rating ?? null);
  const [note, setNote] = useState(feedback?.note ?? '');
  const [noteOpen, setNoteOpen] = useState(Boolean(feedback?.note));
  const [savedToast, setSavedToast] = useState(Boolean(feedback));

  useEffect(() => {
    setRating(feedback?.rating ?? null);
    setNote(feedback?.note ?? '');
    setNoteOpen(Boolean(feedback?.note));
    setSavedToast(Boolean(feedback));
  }, [taskId, feedback]);

  const persist = (nextRating: 'up' | 'down', nextNote: string) => {
    const clean = nextNote.trim().slice(0, 240);
    onSave(taskId, {
      rating: nextRating,
      ...(clean ? { note: clean } : {}),
      updatedAt: new Date().toISOString(),
    });
    setSavedToast(true);
  };

  const handleVote = (next: 'up' | 'down') => {
    setRating(next);
    if (next === 'down') {
      setNoteOpen(true);
    }
    persist(next, note);
  };

  return (
    <div className="ql-feedback-bar">
      <div className="ql-feedback-row">
        <span className="ql-feedback-label">Was this step clear?</span>
        <div className="ql-feedback-actions">
          <button
            type="button"
            className={`ql-feedback-btn ${rating === 'up' ? 'active up' : ''}`}
            onClick={() => handleVote('up')}
            aria-pressed={rating === 'up'}
          >
            <ThumbsUp size={13} />
            <span>Helpful</span>
          </button>
          <button
            type="button"
            className={`ql-feedback-btn ${rating === 'down' ? 'active down' : ''}`}
            onClick={() => handleVote('down')}
            aria-pressed={rating === 'down'}
          >
            <ThumbsDown size={13} />
            <span>Needs work</span>
          </button>
          {rating && !noteOpen && (
            <button type="button" className="ql-link-btn" onClick={() => setNoteOpen(true)}>
              <MessageSquare size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              Add note
            </button>
          )}
          {savedToast && (
            <span className="ql-feedback-saved">
              <Check size={12} />
              <span>Saved</span>
            </span>
          )}
        </div>
      </div>

      {rating && noteOpen && (
        <div className="ql-feedback-note-row">
          <input
            type="text"
            className="ql-feedback-input"
            maxLength={240}
            value={note}
            placeholder="Optional: what was unclear or took longest?"
            aria-label="Step feedback note"
            onChange={(e) => {
              setNote(e.target.value);
              setSavedToast(false);
            }}
          />
          <button type="button" className="ql-secondary-btn compact" onClick={() => persist(rating, note)}>
            Save note
          </button>
        </div>
      )}
    </div>
  );
};
