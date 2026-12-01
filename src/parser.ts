import type { AnswerMode, AnswerPayload, AnswerStatus, QuestionType, RenderedResult } from './types';

const STATUSES: AnswerStatus[] = ['ok', 'unreadable', 'ambiguous', 'not_question'];
const QTYPES: QuestionType[] = [
  'multiple_choice_single',
  'multiple_choice_multi',
  'true_false',
  'numeric',
  'short_answer',
  'code',
  'other',
];

export class ParseError extends Error {}

/** Pull a JSON object out of a model reply that may include code fences or chatter. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) throw new ParseError('The model did not return JSON.');
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      throw new ParseError('The model returned malformed JSON.');
    }
  }
}

function str(v: unknown, max: number): string {
  if (typeof v === 'number') v = String(v);
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
}

/** Validate an untrusted model response into an AnswerPayload. */
export function parseAnswer(raw: unknown, mode: AnswerMode): AnswerPayload {
  const obj = typeof raw === 'string' ? extractJson(raw) : raw;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new ParseError('The model response was not an object.');
  }
  const o = obj as Record<string, unknown>;

  const statusRaw = str(o.status, 20).toLowerCase();
  let status: AnswerStatus = (STATUSES as string[]).includes(statusRaw) ? (statusRaw as AnswerStatus) : 'ok';
  const qRaw = str(o.question_type, 40).toLowerCase();
  const questionType: QuestionType = (QTYPES as string[]).includes(qRaw) ? (qRaw as QuestionType) : 'other';

  const payload: AnswerPayload = {
    status,
    questionType,
    answerChoice: str(o.answer_choice, 40),
    answerText: str(o.answer_text, 300),
    explanation: str(o.explanation, 2000),
    hint: str(o.hint, 600),
    uncertain: o.uncertain === true || o.uncertain === 'true',
    issue: str(o.issue, 300),
  };

  if (status === 'ok') {
    const hasAnswer = payload.answerChoice !== '' || payload.answerText !== '';
    if (mode === 'hint' ? payload.hint === '' && !hasAnswer : !hasAnswer) {
      // An "ok" with nothing in it is not something we can show as an answer.
      status = 'unreadable';
      payload.status = status;
      payload.issue ||= 'The model returned an empty answer.';
    }
  }
  return payload;
}

function joinChoice(choice: string): string {
  const parts = choice
    .split(/\s*(?:,|&|\band\b|\/)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return choice;
  return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
}

/** Turn a validated payload into the one-line text shown in the corner. */
export function renderAnswer(p: AnswerPayload, mode: AnswerMode): RenderedResult {
  if (p.status === 'unreadable') {
    return {
      main: "Can't read the question" + (p.issue ? ' · ' + p.issue : ''),
      detail: 'Try a tighter or larger selection.',
      tone: 'error',
      expanded: false,
    };
  }
  if (p.status === 'not_question') {
    return { main: 'No question found', detail: p.issue, tone: 'muted', expanded: false };
  }
  if (p.status === 'ambiguous') {
    return {
      main: 'Ambiguous' + (p.issue ? ' · ' + p.issue : ''),
      detail: p.explanation,
      tone: 'muted',
      expanded: mode === 'explain',
    };
  }

  if (mode === 'hint') {
    return {
      main: 'Hint · ' + (p.hint || p.explanation),
      detail: p.hint ? p.explanation : '',
      tone: 'answer',
      expanded: false,
    };
  }

  const choice = p.answerChoice ? joinChoice(p.answerChoice) : '';
  let main: string;
  if (mode === 'verify') {
    main = p.answerText || 'Checked';
    if (choice && !main.includes(choice)) main += ' · answer ' + choice;
  } else if (choice && p.answerText && p.answerText.toLowerCase() !== choice.toLowerCase()) {
    main = choice + ' · ' + p.answerText;
  } else {
    main = choice || p.answerText;
  }
  if (p.uncertain) main += ' (unsure)';

  return {
    main,
    detail: p.explanation,
    tone: 'answer',
    expanded: mode === 'explain' || mode === 'verify',
  };
}
