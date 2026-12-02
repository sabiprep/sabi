import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Flag, Loader2, X } from 'lucide-react';
import {
  reportQuestionIssue,
  type ClientQuestionReportReason,
} from '../../utils/activitySyncEngine';
import { sound } from '../../utils/soundEffects';

const REPORT_REASONS: Array<{
  id: ClientQuestionReportReason;
  label: string;
  hint: string;
}> = [
  {
    id: 'wrong_answer',
    label: 'Wrong answer key',
    hint: 'Correct option or explanation looks wrong',
  },
  {
    id: 'broken_math',
    label: 'Broken math / symbols',
    hint: 'Formula, fraction, power, or chemical formula is unreadable',
  },
  {
    id: 'missing_diagram',
    label: 'Missing diagram / table',
    hint: 'Question refers to a figure, graph, or table that is missing',
  },
  {
    id: 'missing_passage',
    label: 'Missing passage',
    hint: 'Comprehension or cloze passage is missing or cut off',
  },
  {
    id: 'typo',
    label: 'Typo / unclear text',
    hint: 'Spelling error or confusing wording in stem or options',
  },
  {
    id: 'other',
    label: 'Other issue',
    hint: 'Anything else that needs SABI content review',
  },
];

export function ReportQuestionModal({
  open,
  questionId,
  subjectLabel,
  onClose,
  onReported,
}: {
  open: boolean;
  questionId: string;
  subjectLabel?: string;
  onClose: () => void;
  onReported?: (result: { ok: boolean; quarantined: boolean; message: string }) => void;
}) {
  const [selectedReason, setSelectedReason] = useState<ClientQuestionReportReason>('broken_math');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleClose = () => {
    setSubmittedMsg(null);
    setDetails('');
    setSubmitting(false);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      sound.playTap();
    } catch {
      // ignore
    }

    const res = await reportQuestionIssue({
      questionId,
      reason: selectedReason,
      details: details.trim() || undefined,
    });

    setSubmitting(false);
    setSubmittedMsg(res.message);
    onReported?.(res);

    window.setTimeout(() => {
      handleClose();
    }, 1150);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#140330]/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Report question issue"
      onClick={handleClose}
    >
      <div
        className="w-full sm:max-w-[460px] rounded-t-[28px] sm:rounded-[28px] bg-white text-[#260559] p-5 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-[14px] bg-[#FFF1F2] text-[#E11D48] flex items-center justify-center shrink-0">
              <Flag size={18} strokeWidth={2.5} />
            </div>
            <div className="min-w-0">
              <h3
                className="text-[19px] font-bold text-[#260559] leading-tight"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                Report Question Issue
              </h3>
              <p className="text-[12px] font-semibold text-[#6E5C91] truncate">
                {subjectLabel ? `${subjectLabel} · ` : ''}ID: {questionId}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close report dialog"
            className="w-9 h-9 rounded-full bg-[#F3ECFF] hover:bg-[#E7D8FF] text-[#260559] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={18} strokeWidth={2.6} />
          </button>
        </div>

        {submittedMsg ? (
          <div className="py-6 text-center space-y-2.5">
            <div className="w-12 h-12 rounded-full bg-[#DCFCE7] text-[#059669] mx-auto flex items-center justify-center">
              <CheckCircle2 size={26} />
            </div>
            <p className="text-[14.5px] font-bold text-[#260559]">{submittedMsg}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <p className="text-[13px] font-semibold text-[#5A467A] leading-snug">
              Help keep SABI 100% exam-accurate. Heavily flagged questions are automatically paused for review.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {REPORT_REASONS.map((item) => {
                const active = selectedReason === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedReason(item.id)}
                    className={`text-left rounded-[16px] px-3.5 py-2.5 border-2 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#F5EFFF] border-[#6C19E5] text-[#260559]'
                        : 'bg-[#FAF8FF] border-[#EAE1FA] text-[#3C2263] hover:border-[#CBB4F6]'
                    }`}
                  >
                    <div className="text-[13px] font-extrabold leading-tight">{item.label}</div>
                    <div className="mt-0.5 text-[11px] font-semibold text-[#6E5C91] leading-snug">
                      {item.hint}
                    </div>
                  </button>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="sabi-report-details"
                className="block text-[12px] font-extrabold text-[#5A467A] mb-1"
              >
                Optional note (max 400 chars)
              </label>
              <textarea
                id="sabi-report-details"
                value={details}
                onChange={(e) => setDetails(e.target.value.slice(0, 400))}
                rows={2}
                placeholder="e.g., Option B should be 14, or the circle diagram is missing..."
                className="w-full rounded-[14px] bg-[#FAF8FF] border-2 border-[#E2D4FA] focus:border-[#6C19E5] focus:outline-none px-3 py-2 text-[13px] font-semibold text-[#260559] resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2.5 rounded-[14px] bg-[#F3ECFF] hover:bg-[#E8DBFF] text-[#3C2263] text-[13px] font-extrabold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-[14px] bg-[#E11D48] hover:brightness-105 text-white text-[13.5px] font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                style={{ boxShadow: '0 3.5px 0 #9F1239' }}
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>Sending...</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle size={15} />
                    <span>Submit Flag</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
