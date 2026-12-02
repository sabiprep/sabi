import React from 'react';
import MathText from '../MathText';

interface AiRichTextProps {
  text: string;
  className?: string;
  bulletClassName?: string;
  headingClassName?: string;
}

/**
 * Renders an inline line supporting `**bold**` spans and KaTeX math (`$...$` / `$$...$$`)
 * strictly using React elements (zero raw HTML injection).
 */
function renderInlineWithMath(line: string, keyPrefix: string): React.ReactNode {
  // Split only on `**...**` bold markers outside math blocks when safe
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const inner = part.slice(2, -2);
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-extrabold">
          <MathText text={inner} />
        </strong>
      );
    }
    return <MathText key={`${keyPrefix}-t-${idx}`} text={part} />;
  });
}

/**
 * Safe, pure-React rich text + KaTeX renderer for SABI AI Tutor replies,
 * Socratic hints, wrong-option diagnoses, and Exam Coach breakdowns.
 */
export function AiRichText({
  text,
  className = 'space-y-2 text-[14px] sm:text-[15px] font-semibold leading-relaxed text-[#260559] break-words',
  bulletClassName = 'bg-[#6C19E5]',
  headingClassName = 'text-[14.5px] sm:text-[15.5px] font-extrabold text-[#260559] pt-1',
}: AiRichTextProps) {
  const normalized = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return (
    <div className={className}>
      {blocks.map((block, bIdx) => {
        const lines = block
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);

        // Single markdown heading (e.g., "### Step 1")
        if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
          const title = lines[0].replace(/^#{1,3}\s+/, '');
          return (
            <h4 key={bIdx} className={headingClassName}>
              {renderInlineWithMath(title, `h-${bIdx}`)}
            </h4>
          );
        }

        // Unordered bullet list
        const isUnorderedList =
          lines.length >= 2 && lines.every((l) => /^[-*•]\s+/.test(l));
        if (isUnorderedList) {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-0.5">
              {lines.map((line, lIdx) => (
                <li key={lIdx} className="flex items-start gap-2">
                  <span
                    className={`mt-2 w-1.5 h-1.5 rounded-full shrink-0 ${bulletClassName}`}
                  />
                  <span className="min-w-0 flex-1">
                    {renderInlineWithMath(
                      line.replace(/^[-*•]\s+/, ''),
                      `ul-${bIdx}-${lIdx}`
                    )}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        // Numbered step list (e.g. "1. First..." "2. Second...")
        const isNumberedList =
          lines.length >= 2 && lines.every((l) => /^\d+[.)]\s+/.test(l));
        if (isNumberedList) {
          return (
            <ol key={bIdx} className="space-y-1.5 pl-0.5">
              {lines.map((line, lIdx) => {
                const match = line.match(/^(\d+)[.)]\s+(.*)$/);
                const num = match ? match[1] : String(lIdx + 1);
                const content = match ? match[2] : line;
                return (
                  <li key={lIdx} className="flex items-start gap-2">
                    <span className="mt-0.5 w-5 h-5 rounded-full bg-[#EFE6FF] text-[#6C19E5] font-extrabold text-[11px] flex items-center justify-center shrink-0">
                      {num}
                    </span>
                    <span className="min-w-0 flex-1">
                      {renderInlineWithMath(content, `ol-${bIdx}-${lIdx}`)}
                    </span>
                  </li>
                );
              })}
            </ol>
          );
        }

        // Mixed paragraph / multi-line block
        return (
          <div key={bIdx} className="space-y-1">
            {lines.map((line, lIdx) => {
              if (/^#{1,3}\s+/.test(line)) {
                return (
                  <h4 key={lIdx} className={headingClassName}>
                    {renderInlineWithMath(line.replace(/^#{1,3}\s+/, ''), `mh-${bIdx}-${lIdx}`)}
                  </h4>
                );
              }
              if (/^[-*•]\s+/.test(line)) {
                return (
                  <div key={lIdx} className="flex items-start gap-2">
                    <span
                      className={`mt-2 w-1.5 h-1.5 rounded-full shrink-0 ${bulletClassName}`}
                    />
                    <span className="min-w-0 flex-1">
                      {renderInlineWithMath(line.replace(/^[-*•]\s+/, ''), `mb-${bIdx}-${lIdx}`)}
                    </span>
                  </div>
                );
              }
              return (
                <p key={lIdx}>
                  {renderInlineWithMath(line, `p-${bIdx}-${lIdx}`)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
