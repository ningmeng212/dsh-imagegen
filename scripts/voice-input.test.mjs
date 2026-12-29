import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appendVoiceTranscript,
  classifyVoiceError,
  createVoiceRecognition,
  voiceInputSupported,
  voiceRecognitionLanguage,
  voiceTranscriptFromEvent,
} from '../src/client/voice-input.ts'

class FakeRecognition {
  lang = ''
  continuous = false
  interimResults = false
  onstart = null
  onresult = null
  onerror = null
  onend = null
  started = false
  stopped = false
  aborted = false
  start() { this.started = true }
  stop() { this.stopped = true }
  abort() { this.aborted = true }
}

test('detects standard and webkit-prefixed speech recognition', () => {
  assert.equal(voiceInputSupported({}), false)
  assert.equal(voiceInputSupported({ SpeechRecognition: FakeRecognition }), true)
  assert.equal(voiceInputSupported({ webkitSpeechRecognition: FakeRecognition }), true)
  assert.equal(voiceInputSupported(null), false)
})

test('creates a recognizer and maps UI languages to BCP 47 tags', () => {
  const recognition = createVoiceRecognition({ webkitSpeechRecognition: FakeRecognition })
  assert.ok(recognition instanceof FakeRecognition)
  assert.equal(createVoiceRecognition({}), null)
  assert.equal(voiceRecognitionLanguage('zh'), 'zh-CN')
  assert.equal(voiceRecognitionLanguage('en'), 'en-US')
  assert.equal(voiceRecognitionLanguage('ru'), 'ru-RU')
})

test('appendVoiceTranscript joins English with a space and Chinese directly', () => {
  assert.equal(appendVoiceTranscript('', ' a red   fox '), 'a red fox')
  assert.equal(appendVoiceTranscript('a red', 'fox'), 'a red fox')
  assert.equal(appendVoiceTranscript('a red.', 'fox'), 'a red. fox')
  assert.equal(appendVoiceTranscript('一只红色', '狐狸'), '一只红色狐狸')
  assert.equal(appendVoiceTranscript('一只红色 ', ' 狐狸'), '一只红色狐狸')
  assert.equal(appendVoiceTranscript('keep me', '   '), 'keep me')
})

test('voiceTranscriptFromEvent joins cumulative results in order', () => {
  const results = [
    [{ transcript: 'one ' }],
    [{ transcript: 'two' }],
  ]
  assert.equal(voiceTranscriptFromEvent(results), 'one two')
  assert.equal(voiceTranscriptFromEvent([]), '')
})

test('classifies speech errors into UI-facing categories', () => {
  assert.equal(classifyVoiceError('aborted'), 'aborted')
  assert.equal(classifyVoiceError('not-allowed'), 'denied')
  assert.equal(classifyVoiceError('service-not-allowed'), 'denied')
  assert.equal(classifyVoiceError('no-speech'), 'no-speech')
  assert.equal(classifyVoiceError('network'), 'network')
  assert.equal(classifyVoiceError('audio-capture'), 'failed')
})
