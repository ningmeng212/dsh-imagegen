import type { ImageGenLanguage } from '../locale-tables.ts'

/**
 * Thin, testable wrapper around the browser SpeechRecognition API.
 * The panel owns the recognizer lifecycle; this module keeps the DOM access
 * and transcript/error normalisation framework-free.
 */
export interface VoiceRecognitionAlternative {
  transcript: string
}

export interface VoiceRecognitionResult {
  readonly isFinal: boolean
  readonly length: number
  [index: number]: VoiceRecognitionAlternative | undefined
}

export interface VoiceRecognitionEvent {
  results: ArrayLike<VoiceRecognitionResult>
}

export interface VoiceRecognitionErrorEvent {
  error: string
}

export interface VoiceRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onresult: ((event: VoiceRecognitionEvent) => void) | null
  onerror: ((event: VoiceRecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

export type VoiceRecognitionConstructor = new () => VoiceRecognitionLike

export type VoiceErrorKind = 'aborted' | 'denied' | 'no-speech' | 'network' | 'failed'

export function voiceRecognitionConstructor(scope: unknown = globalThis): VoiceRecognitionConstructor | null {
  if (scope === null || typeof scope !== 'object') return null
  const candidate = scope as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  const ctor = candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition
  return typeof ctor === 'function' ? ctor as VoiceRecognitionConstructor : null
}

export function voiceInputSupported(scope: unknown = globalThis): boolean {
  return voiceRecognitionConstructor(scope) !== null
}

export function createVoiceRecognition(scope: unknown = globalThis): VoiceRecognitionLike | null {
  const Ctor = voiceRecognitionConstructor(scope)
  if (Ctor === null) return null
  return new Ctor()
}

export function voiceRecognitionLanguage(language: ImageGenLanguage): string {
  if (language === 'zh') return 'zh-CN'
  if (language === 'ru') return 'ru-RU'
  return 'en-US'
}

/** Join the committed prompt and one recognition session without duplicating it. */
export function appendVoiceTranscript(base: string, transcript: string): string {
  const cleanBase = base.replace(/\s+$/u, '')
  const cleanTranscript = transcript.replace(/\s+/gu, ' ').trim()
  if (cleanTranscript === '') return cleanBase
  if (cleanBase === '') return cleanTranscript
  const needsSpace = /[A-Za-z0-9.,!?;:]$/u.test(cleanBase.slice(-1))
  return `${cleanBase}${needsSpace ? ' ' : ''}${cleanTranscript}`
}

/** Browser results are cumulative; join their current best alternatives. */
export function voiceTranscriptFromEvent(results: ArrayLike<VoiceRecognitionResult>): string {
  let transcript = ''
  for (let index = 0; index < results.length; index += 1) {
    transcript += results[index]?.[0]?.transcript ?? ''
  }
  return transcript
}

export function classifyVoiceError(error: string): VoiceErrorKind {
  if (error === 'aborted') return 'aborted'
  if (error === 'not-allowed' || error === 'service-not-allowed') return 'denied'
  if (error === 'no-speech') return 'no-speech'
  if (error === 'network') return 'network'
  return 'failed'
}
