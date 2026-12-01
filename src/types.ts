export type ProviderId = 'gemini' | 'anthropic' | 'openai' | 'compatible';
export type AnswerMode = 'quick' | 'explain' | 'hint' | 'verify';
export type Corner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export type Theme = 'auto' | 'system' | 'light' | 'dark';

export interface Settings {
  provider: ProviderId;
  models: Record<ProviderId, string>;
  apiKeys: Record<ProviderId, string>;
  /** Base URL for an OpenAI-compatible server, e.g. http://localhost:11434/v1 */
  compatibleBaseUrl: string;
  mode: AnswerMode;
  textSize: number;
  position: Corner;
  theme: Theme;
  /** Seconds before the result fades away. 0 = stay until dismissed. */
  displaySeconds: number;
  timeoutSeconds: number;
  historyEnabled: boolean;
  allSites: boolean;
  approvedSites: string[];
}

export type AnswerStatus = 'ok' | 'unreadable' | 'ambiguous' | 'not_question';

export type QuestionType =
  | 'multiple_choice_single'
  | 'multiple_choice_multi'
  | 'true_false'
  | 'numeric'
  | 'short_answer'
  | 'code'
  | 'other';

/** Validated structured answer returned by every provider. */
export interface AnswerPayload {
  status: AnswerStatus;
  questionType: QuestionType;
  answerChoice: string;
  answerText: string;
  explanation: string;
  hint: string;
  uncertain: boolean;
  issue: string;
}

export type AnalysisInput =
  | { kind: 'text'; text: string; source: 'selection' | 'visible' }
  | { kind: 'image'; mime: string; base64: string };

export interface RenderedResult {
  main: string;
  detail: string;
  tone: 'answer' | 'error' | 'muted';
  expanded: boolean;
}

export interface HistoryEntry {
  at: number;
  mode: AnswerMode;
  input: string;
  main: string;
  detail: string;
}

export interface RegionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Messages sent from the background to the content script. */
export type ToContent =
  | { type: 'nano:start-region' }
  | { type: 'nano:status'; text: string }
  | { type: 'nano:result'; result: RenderedResult }
  | { type: 'nano:toggle-expand' }
  | { type: 'nano:hide' }
  | { type: 'nano:ping' };

/** Messages sent to the background (from content, popup or options). */
export type ToBackground =
  | { type: 'nano:region-selected'; rect: RegionRect; viewportWidth: number; viewportHeight: number }
  | { type: 'nano:region-cancelled' }
  | { type: 'nano:cancel' }
  | { type: 'nano:popup-start-region'; tabId: number }
  | { type: 'nano:test-connection' }
  | { type: 'nano:list-models'; provider: ProviderId };
