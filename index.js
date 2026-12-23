import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'

const { SpeechTranscriptionError } = await import('@deepseek-ai/dsh-experimental-speech-to-text')
  .catch(() => ({
    SpeechTranscriptionError: class extends Error {
      constructor(code, message, options) {
        super(message, options)
        this.name = 'SpeechTranscriptionError'
        this.code = code
      }
    }
  }))

export const name = 'whisper-local'
export const inject = ['speechToText']

const DEFAULT_TIMEOUT_MS = 120_000
const MAX_PROMPT_CHARS = 700

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

export function parseWav(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 44) {
    throw new SpeechTranscriptionError('invalid-audio', 'Пустой или слишком короткий WAV.')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ascii = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length))
  if (ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WAVE') {
    throw new SpeechTranscriptionError('invalid-audio', 'Ожидается WAV-файл.')
  }
  let offset = 12
  let format = null
  let dataBytes = null
  while (offset + 8 <= bytes.byteLength) {
    const id = ascii(offset, 4)
    const size = view.getUint32(offset + 4, true)
    const body = offset + 8
    if (body + size > bytes.byteLength) break
    if (id === 'fmt ') {
      if (size < 16) throw new SpeechTranscriptionError('invalid-audio', 'Повреждён fmt-блок WAV.')
      format = {
        code: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        rate: view.getUint32(body + 4, true),
        byteRate: view.getUint32(body + 8, true),
        bits: view.getUint16(body + 14, true)
      }
    } else if (id === 'data') {
      dataBytes = size
    }
    offset = body + size + (size % 2)
  }
  if (!format || dataBytes === null || format.code !== 1 || format.channels !== 1 ||
      format.rate !== 16_000 || format.bits !== 16 || !format.byteRate) {
    throw new SpeechTranscriptionError('invalid-audio',
      'Нужен WAV PCM16, 16 кГц, моно.')
  }
  return {seconds: dataBytes / format.byteRate}
}

function normalizeTerms(value) {
  if (!Array.isArray(value?.terms)) return {version: 0, terms: []}
  const terms = []
  for (const item of value.terms) {
    if (!item || typeof item.canonical !== 'string' || !item.canonical.trim()) continue
    const canonical = item.canonical.trim()
    const aliases = Array.isArray(item.aliases)
      ? item.aliases.filter(alias => typeof alias === 'string' && alias.trim().length >= 2)
        .map(alias => alias.trim())
      : []
    terms.push({canonical, aliases})
  }
  return {version: Number.isSafeInteger(value.version) ? value.version : 0, terms}
}

export async function loadDictionary(path, cache) {
  try {
    const info = await stat(path)
    if (cache && cache.mtimeMs === info.mtimeMs && cache.path === path) return cache.value
    const value = normalizeTerms(JSON.parse(await readFile(path, 'utf8')))
    if (cache) Object.assign(cache, {path, mtimeMs: info.mtimeMs, value})
    return value
  } catch {
    return {version: 0, terms: []}
  }
}

export function buildPrompt(dictionary) {
  return dictionary.terms.map(term => term.canonical).join(', ').slice(0, MAX_PROMPT_CHARS)
}

export function applyDictionary(text, dictionary) {
  let result = text
  for (const term of dictionary.terms) {
    const variants = [term.canonical, ...term.aliases]
      .filter((value, index, all) => all.indexOf(value) === index)
      .sort((left, right) => right.length - left.length)
    for (const variant of variants) {
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(variant)}(?![\\p{L}\\p{N}])`, 'giu')
      result = result.replace(pattern, term.canonical)
    }
  }
  return result
}

export function apply(ctx, config = {}) {
  const baseUrl = String(config.baseUrl || 'http://127.0.0.1:18797').replace(/\/+$/u, '')
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/u.test(baseUrl)) {
    throw new Error('whisper-local baseUrl must be a loopback HTTP URL')
  }
  const timeoutMs = Number.isSafeInteger(config.timeoutMs) ? config.timeoutMs : DEFAULT_TIMEOUT_MS
  const dictionaryPath = String(config.dictionaryPath || '').replace(/^~(?=\/)/u, homedir())
  const cache = {}

  ctx.effect(() => {
    const unregister = ctx.speechToText.register({
      info: {
        id: 'whisper-local',
        name: 'Whisper large-v3-turbo (local)',
        location: 'host-local',
        languages: ['auto', 'ru'],
        setupEstimate: {
          recommendedDiskBytes: 2_000_000_000,
          expectedMemoryBytes: 4_000_000_000,
          minimumMinutes: 1,
          maximumMinutes: 5
        }
      },
      transcribe: async (input, signal) => {
        const started = performance.now()
        const audio = parseWav(input.audio)
        const dictionary = dictionaryPath
          ? await loadDictionary(dictionaryPath, cache)
          : {version: 0, terms: []}
        const form = new FormData()
        form.append('file', new Blob([input.audio], {type: 'audio/wav'}), 'audio.wav')
        form.append('language', input.language === 'ru' ? 'ru' : 'auto')
        form.append('prompt', buildPrompt(dictionary))
        form.append('response_format', 'json')
        form.append('temperature', '0')
        form.append('beam_size', '5')

        const controller = new AbortController()
        const abort = () => controller.abort(signal.reason)
        signal.addEventListener('abort', abort, {once: true})
        const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs)
        try {
          const response = await fetch(`${baseUrl}/inference`, {
            method: 'POST',
            body: form,
            signal: controller.signal
          })
          if (!response.ok) {
            const code = response.status === 400 ? 'invalid-audio'
              : response.status === 429 ? 'rate-limited'
              : response.status === 503 ? 'service-unavailable'
              : 'service-error'
            throw new SpeechTranscriptionError(code, `whisper-server HTTP ${response.status}`)
          }
          const data = await response.json()
          const rawText = typeof data.text === 'string' ? data.text.trim() : ''
          return {
            text: applyDictionary(rawText, dictionary),
            audioSeconds: audio.seconds,
            inferenceSeconds: (performance.now() - started) / 1000
          }
        } catch (error) {
          if (error instanceof SpeechTranscriptionError) throw error
          if (signal.aborted) throw new SpeechTranscriptionError('service-error', 'Запись отменена')
          if (controller.signal.aborted) throw new SpeechTranscriptionError('timeout', 'whisper-server не ответил вовремя')
          throw new SpeechTranscriptionError('service-unavailable',
            'Локальный whisper-server недоступен. Запустите LaunchAgent.', {cause: error})
        } finally {
          clearTimeout(timer)
          signal.removeEventListener('abort', abort)
        }
      }
    })
    return unregister
  })
}
