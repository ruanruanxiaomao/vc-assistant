import { ApiError, request } from '../api/client.js'
import { nativeSpeechAvailable, nativeSynthesize, nativeTranscribe } from '../api/nativeSpeech.js'
import { synthesizeLocalTts, transcribeLocalSpeech } from './localTts.js'
import {
  synthesizeDeepSeek,
  transcribeDeepSeek,
  type SpeechAudio,
  type SpeechAudioFormat,
} from '../api/speech.js'
import { useSettings, type SpeechProviderId } from '../settings.js'

export type AsrProvider = {
  id: SpeechProviderId
  transcribe: (audio: Blob, signal: AbortSignal) => Promise<string>
}

export type TtsProvider = {
  id: SpeechProviderId
  synthesize: (text: string, signal: AbortSignal, voice?: string) => Promise<SpeechAudio>
}

const trimTrailingSlash = (url: string) => url.trim().replace(/\/+$/, '')

const openAiAsr: AsrProvider = {
  id: 'openai-compatible',
  async transcribe(audio, signal) {
    const settings = useSettings.getState()
    const url = `${trimTrailingSlash(settings.asrBaseUrl)}/audio/transcriptions`
    const apiKey = settings.voiceApiKey || settings.apiKey || ''
    if (nativeSpeechAvailable()) {
      return nativeTranscribe(url, apiKey, audio, settings.asrModel, signal)
    }
    const form = new FormData()
    form.append('file', audio, 'recording.wav')
    if (settings.asrModel) {
      form.append('model', settings.asrModel)
    }
    const response = await request(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal,
    })
    const payload = (await response.json()) as { text?: unknown }
    if (typeof payload.text !== 'string') {
      throw new ApiError('protocol', 'ASR response missing text')
    }
    return payload.text
  },
}

const detectFormat = (contentType: string): SpeechAudioFormat => {
  if (contentType.includes('mp3') || contentType.includes('mpeg')) {
    return 'mp3'
  }
  if (contentType.includes('wav')) {
    return 'wav'
  }
  if (contentType.includes('opus') || contentType.includes('ogg')) {
    return 'opus'
  }
  return 'pcm'
}

const openAiTts: TtsProvider = {
  id: 'openai-compatible',
  async synthesize(text, signal, voice) {
    const settings = useSettings.getState()
    const url = `${trimTrailingSlash(settings.ttsBaseUrl)}/audio/speech`
    const apiKey = settings.voiceApiKey || settings.apiKey || ''
    const payload = {
      model: settings.ttsModel || 'tts-1',
      input: text,
      voice: voice || settings.ttsVoice || 'alloy',
      response_format: 'pcm',
    }
    if (nativeSpeechAvailable()) {
      return nativeSynthesize(url, apiKey, payload, signal)
    }
    const response = await request(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal,
    })
    if (!response.body) {
      throw new ApiError('protocol', 'TTS response has no audio body')
    }
    return {
      stream: response.body,
      format: detectFormat(response.headers.get('Content-Type') ?? ''),
      sampleRate: 24000,
    }
  },
}

const localAsr: AsrProvider = {
  id: 'local',
  async transcribe(audio, signal) {
    return transcribeLocalSpeech(audio, signal)
  },
}

const localTts: TtsProvider = {
  id: 'local',
  async synthesize(text, signal, voice) {
    const settings = useSettings.getState()
    return synthesizeLocalTts(
      text,
      voice || settings.ttsVoice || 'en_US-hfc_female',
      settings.ttsSpeed || 1.1,
      signal
    )
  },
}

const deepSeekAsr: AsrProvider = {
  id: 'deepseek',
  async transcribe(audio, signal) {
    const settings = useSettings.getState()
    return transcribeDeepSeek(
      { baseUrl: settings.asrBaseUrl, apiKey: settings.voiceApiKey || settings.apiKey || '' },
      audio,
      signal
    )
  },
}

const deepSeekTts: TtsProvider = {
  id: 'deepseek',
  async synthesize(text, signal, voice) {
    const settings = useSettings.getState()
    return synthesizeDeepSeek(
      {
        baseUrl: settings.ttsBaseUrl,
        apiKey: settings.voiceApiKey || settings.apiKey || '',
        voice: voice || settings.ttsVoice || 'stella',
      },
      text,
      signal
    )
  },
}

const asrProviders: Record<SpeechProviderId, AsrProvider> = {
  deepseek: deepSeekAsr,
  'openai-compatible': openAiAsr,
  local: localAsr,
}

const ttsProviders: Record<SpeechProviderId, TtsProvider> = {
  deepseek: deepSeekTts,
  'openai-compatible': openAiTts,
  local: localTts,
}

export const transcribeAudio = (audio: Blob, signal: AbortSignal) =>
  asrProviders[useSettings.getState().asrProvider].transcribe(audio, signal)

export const synthesizeSpeech = (text: string, signal: AbortSignal, voice?: string) =>
  ttsProviders[useSettings.getState().ttsProvider].synthesize(text, signal, voice)
