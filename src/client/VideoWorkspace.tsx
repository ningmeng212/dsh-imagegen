/** Video-generation studio workspace: compose → host video job → saved video library. */
import { useEffect, useRef, useState } from 'react'
import { Download, Film, Settings, Trash2, Upload } from 'lucide-react'
import type { ImageGenApi } from './api.ts'
import { resolveChannelProtocol, type ChannelConfig, type VideoEntry } from '../protocol.ts'
import { errorMessage, tt } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import css from './video-workspace.module.css'

/** File extension for a saved video MIME type. */
function videoExt(mime: string): string {
  switch (mime.split(';')[0]!.trim()) {
    case 'video/webm': return 'webm'
    case 'video/quicktime': return 'mov'
    case 'video/x-matroska': return 'mkv'
    case 'video/mpeg': return 'mpeg'
    default: return 'mp4'
  }
}

export function VideoWorkspace({ api, channels, active, onOpenSettings }: {
  api: ImageGenApi
  channels: ChannelConfig[]
  active: boolean
  onOpenSettings: () => void
}): React.JSX.Element {
  useImageGenLanguageTick()
  const videoChannels = channels.filter(channel =>
    resolveChannelProtocol(channel.apiUrl, channel.protocol) === 'videos' && channel.models.length > 0)
  const [channelId, setChannelId] = useState('')
  const [model, setModel] = useState('')
  const [prompt, setPrompt] = useState('')
  const [size, setSize] = useState('')
  const [seconds, setSeconds] = useState('')
  const [reference, setReference] = useState<{ dataUrl: string; name: string } | undefined>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [videos, setVideos] = useState<VideoEntry[]>([])
  const [loaded, setLoaded] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const runEpoch = useRef(0)

  const channel = videoChannels.find(item => item.id === channelId) ?? videoChannels[0]
  const models = channel?.models ?? []
  const activeModel = models.find(item => item.alias === model)?.alias ?? models[0]?.alias ?? ''

  useEffect(() => {
    if (!active || loaded) return
    setLoaded(true)
    void api.videoList()
      .then(list => { setVideos(list) })
      .catch(error => { setError(errorMessage(error)) })
  }, [active, loaded, api])

  useEffect(() => () => { runEpoch.current++ }, [])

  const pickReference = (file: File | undefined): void => {
    if (file === undefined) return
    if (!file.type.startsWith('image/')) {
      setError(tt('video.referenceInvalid'))
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      setError(tt('video.referenceTooLarge'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setReference({ dataUrl: String(reader.result), name: file.name })
      setError('')
    }
    reader.onerror = () => { setError(tt('video.referenceFailed')) }
    reader.readAsDataURL(file)
  }

  const handleGenerate = async (): Promise<void> => {
    const text = prompt.trim()
    if (text === '') {
      setError(tt('video.promptRequired'))
      return
    }
    if (channel === undefined || activeModel === '') {
      setError(tt('video.noChannel'))
      return
    }
    setBusy(true)
    setError('')
    const epoch = ++runEpoch.current
    try {
      const result = await api.videoGenerate({
        model: activeModel,
        prompt: text,
        channelId: channel.id,
        ...size.trim() === '' ? {} : { size: size.trim() },
        ...seconds.trim() === '' ? {} : { seconds: seconds.trim() },
        ...reference === undefined ? {} : { referenceImage: reference.dataUrl },
      })
      if (epoch !== runEpoch.current) return
      setVideos(result.videos)
    } catch (error) {
      if (epoch === runEpoch.current) setError(errorMessage(error))
    } finally {
      if (epoch === runEpoch.current) setBusy(false)
    }
  }

  const handleRemove = async (id: string): Promise<void> => {
    if (typeof window !== 'undefined' && !window.confirm(tt('video.removeConfirm'))) return
    setError('')
    try {
      setVideos(await api.videoRemove(id))
    } catch (error) {
      setError(errorMessage(error))
    }
  }

  return (
    <section className={css.workspace} tabIndex={-1} aria-label={tt('video.title')}>
      <header className={css.header}>
        <div className={css.eyebrow}><Film size={13} aria-hidden="true" />{tt('video.eyebrow')}</div>
        <h2>{tt('video.title')}</h2>
        <p>{tt('video.hint')}</p>
      </header>
      {videoChannels.length === 0 ? (
        <div className={css.empty}>
          <p>{tt('video.noChannel')}</p>
          <button type="button" className={css.secondary} onClick={onOpenSettings}>
            <Settings size={14} aria-hidden="true" />{tt('video.openSettings')}
          </button>
        </div>
      ) : (
        <div className={css.columns}>
          <section className={css.formCard}>
            <h3>{tt('video.compose')}</h3>
            <label>{tt('video.channel')}
              <select
                value={channel?.id ?? ''}
                disabled={busy}
                onChange={event => { setChannelId(event.target.value); setModel('') }}
              >
                {videoChannels.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label>{tt('video.model')}
              <select value={activeModel} disabled={busy} onChange={event => { setModel(event.target.value) }}>
                {models.map(item => <option key={item.alias} value={item.alias}>{item.alias}</option>)}
              </select>
            </label>
            <label>{tt('video.prompt')}
              <textarea
                value={prompt}
                rows={5}
                disabled={busy}
                placeholder={tt('video.promptPlaceholder')}
                onChange={event => { setPrompt(event.target.value) }}
              />
            </label>
            <div className={css.row}>
              <label>{tt('video.size')}
                <input value={size} disabled={busy} placeholder={tt('video.sizePlaceholder')} onChange={event => { setSize(event.target.value) }} />
              </label>
              <label>{tt('video.seconds')}
                <input value={seconds} disabled={busy} inputMode="numeric" placeholder="8" onChange={event => { setSeconds(event.target.value) }} />
              </label>
            </div>
            <div className={css.refBox}>
              <div className={css.refHead}>
                <span>{tt('video.reference')}</span>
                {reference !== undefined ? (
                  <button type="button" className={css.linkButton} disabled={busy} onClick={() => { setReference(undefined) }}>
                    {tt('video.removeReference')}
                  </button>
                ) : null}
              </div>
              {reference !== undefined
                ? <img className={css.refPreview} src={reference.dataUrl} alt={reference.name} />
                : <p className={css.muted}>{tt('video.referenceHint')}</p>}
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                hidden
                onChange={event => { pickReference(event.target.files?.[0]); event.target.value = '' }}
              />
              <button type="button" className={css.secondary} disabled={busy} onClick={() => { fileInput.current?.click() }}>
                <Upload size={14} aria-hidden="true" />{tt('video.uploadReference')}
              </button>
            </div>
            {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
            <button
              type="button"
              className={css.primary}
              disabled={busy || prompt.trim() === '' || channel === undefined || activeModel === ''}
              onClick={() => { void handleGenerate() }}
            >
              {busy ? <><span className={css.spinner} aria-hidden="true" />{tt('video.generating')}</> : tt('video.generate')}
            </button>
          </section>
          <section className={css.library}>
            <h3>{tt('video.library')}<span className={css.count}>{videos.length}</span></h3>
            {videos.length === 0 ? <p className={css.muted}>{tt('video.empty')}</p> : (
              <div className={css.grid}>
                {videos.map(entry => (
                  <article key={entry.id} className={css.card}>
                    <video className={css.video} src={entry.url} controls playsInline preload="metadata" />
                    <div className={css.cardBody}>
                      <p className={css.prompt} title={entry.prompt}>{entry.prompt}</p>
                      <p className={css.meta}>
                        {entry.model}
                        {entry.size === undefined ? '' : ` · ${entry.size}`}
                        {entry.seconds === undefined ? '' : ` · ${entry.seconds}s`}
                        {entry.width !== undefined && entry.height !== undefined ? ` · ${entry.width}×${entry.height}` : ''}
                      </p>
                      <div className={css.cardActions}>
                        <a className={css.linkButton} href={entry.url} download={`dsh-video-${entry.id}.${videoExt(entry.mime)}`}>
                          <Download size={13} aria-hidden="true" />{tt('video.download')}
                        </a>
                        <button type="button" className={css.dangerButton} onClick={() => { void handleRemove(entry.id) }}>
                          <Trash2 size={13} aria-hidden="true" />{tt('video.remove')}
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  )
}
