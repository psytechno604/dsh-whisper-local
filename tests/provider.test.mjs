import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, applyDictionary, buildPrompt, parseWav } from '../index.js'

function wav(seconds = 1) {
  const samples = Math.round(16_000 * seconds)
  const data = samples * 2
  const bytes = new Uint8Array(44 + data)
  const view = new DataView(bytes.buffer)
  const put = (offset, value) => [...value].forEach((char, index) => {
    bytes[offset + index] = char.charCodeAt(0)
  })
  put(0, 'RIFF')
  view.setUint32(4, 36 + data, true)
  put(8, 'WAVE')
  put(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16_000, true)
  view.setUint32(28, 32_000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  put(36, 'data')
  view.setUint32(40, data, true)
  return bytes
}

test('parses canonical 16 kHz mono PCM16 WAV', () => {
  assert.equal(parseWav(wav(1)).seconds, 1)
})

test('rejects non-WAV audio', () => {
  assert.throws(() => parseWav(new Uint8Array(100)), /WAV/)
})

test('applies the dictionary without touching unrelated words', () => {
  const dictionary = {
    version: 1,
    terms: [
      {canonical: 'PostgreSQL', aliases: ['постгрес', 'постгресс']},
      {canonical: 'Kubernetes', aliases: ['кубер']}
    ]
  }
  assert.equal(applyDictionary('Развернул постгрес и кубер', dictionary),
    'Развернул PostgreSQL и Kubernetes')
  assert.equal(applyDictionary('кубик и постгресс', dictionary),
    'кубик и PostgreSQL')
})

test('builds a bounded prompt', () => {
  const dictionary = {version: 1, terms: [{canonical: 'PostgreSQL', aliases: []}]}
  assert.equal(buildPrompt(dictionary), 'PostgreSQL')
})

test('provider posts WAV to whisper-server and applies the dictionary', async () => {
  let provider
  const context = {
    effect(callback) { callback() },
    speechToText: {
      register(value) {
        provider = value
        return async () => {}
      }
    }
  }
  apply(context, {baseUrl: 'http://127.0.0.1:18797', dictionaryPath: '/tmp/missing-dictionary.json'})
  const original = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:18797/inference')
    assert.equal(options.method, 'POST')
    return new Response(JSON.stringify({text: 'Развернул постгрес'}), {
      status: 200,
      headers: {'content-type': 'application/json'}
    })
  }
  try {
    const result = await provider.transcribe({audio: wav(1), language: 'ru'}, new AbortController().signal)
    assert.equal(result.text, 'Развернул постгрес')
    assert.equal(result.audioSeconds, 1)
  } finally {
    globalThis.fetch = original
  }
})
