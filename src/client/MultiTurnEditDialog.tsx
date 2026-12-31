import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GeneratedImage } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import { errorMessage, tt } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import { downloadBlob, downloadImage, imageExtension } from './result-board.ts'
import { createZipStore } from '../zip-store.ts'
import {
  MULTITURN_PROJECT_ERRORS,
  MULTITURN_PROJECT_MAX_BYTES,
  exportMultiTurnProject,
  multiTurnBranchArchive,
  parseMultiTurnProject,
} from './multiturn-project.ts'
import {
  MULTITURN_MAX_ROUNDS,
  appendMultiTurnBranch,
  buildMultiTurnRequest,
  createMultiTurnRound,
  multiTurnBranchPaths,
  multiTurnLeaves,
  multiTurnPath,
  resolveMultiTurnBranchPair,
  validateMultiTurnInstruction,
  type MultiTurnBase,
  type MultiTurnRound,
} from './multiturn-edit.ts'
import css from './multiturn-edit-dialog.module.css'

interface ResolvedImage {
  image: GeneratedImage
  src: string
}

async function resolveSource(image: GeneratedImage, src: string): Promise<ResolvedImage> {
  if (image.b64 !== '') return { image, src: `data:${image.mime || 'image/png'};base64,${image.b64}` }
  let dataUrl = src
  if (!src.startsWith('data:')) {
    const response = await fetch(src, { cache: 'no-store', credentials: 'same-origin' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const blob = await response.blob()
    dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => { resolve(String(reader.result)) }
      reader.onerror = () => { reject(new Error(tt('multiturn.loadError'))) }
      reader.readAsDataURL(blob)
    })
  }
  const comma = dataUrl.indexOf(',')
  if (comma < 0) throw new Error(tt('multiturn.loadError'))
  const header = dataUrl.slice(5, dataUrl.indexOf(';'))
  return {
    image: { ...image, b64: dataUrl.slice(comma + 1), mime: image.mime || header || 'image/png' },
    src: dataUrl,
  }
}

export function MultiTurnEditDialog({ api, image, src, base, onClose }: {
  api: ImageGenApi
  image: GeneratedImage
  src: string
  base: MultiTurnBase
  onClose: () => void
}): React.JSX.Element {
  useImageGenLanguageTick()
  const dialog = useRef<HTMLDialogElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const heading = useId()
  const [rounds, setRounds] = useState<MultiTurnRound[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [compare, setCompare] = useState(false)
  const [slider, setSlider] = useState(false)
  const [sliderA, setSliderA] = useState<string | null>(null)
  const [sliderB, setSliderB] = useState<string | null>(null)
  const [sliderPos, setSliderPos] = useState(50)
  const [instruction, setInstruction] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [zipBusy, setZipBusy] = useState(false)
  const [projectBusy, setProjectBusy] = useState(false)
  const [importedBase, setImportedBase] = useState<MultiTurnBase | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    setRounds([])
    setActiveId(null)
    setCompare(false)
    setSlider(false)
    setSliderA(null)
    setSliderB(null)
    setSliderPos(50)
    setImportedBase(null)
    void resolveSource(image, src).then(resolved => {
      if (cancelled) return
      const initial = createMultiTurnRound('', resolved.image)
      setRounds([initial])
      setActiveId(initial.id)
    }).catch(caught => {
      if (!cancelled) setError(errorMessage(caught))
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [image, src])

  useEffect(() => {
    const element = listRef.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }, [activeId, rounds])

  const path = multiTurnPath(rounds, activeId)
  const leaves = multiTurnLeaves(rounds)
  const branches = multiTurnBranchPaths(rounds)
  const comparing = compare && leaves.length > 1
  const sliding = slider && leaves.length > 1
  const sliderPair = resolveMultiTurnBranchPair(leaves, sliderA, sliderB)
  const branchA = sliderPair === undefined ? undefined : branches.find(branch => branch.leafId === sliderPair.a)
  const branchB = sliderPair === undefined ? undefined : branches.find(branch => branch.leafId === sliderPair.b)
  const latest = path[path.length - 1]
  const reachedLimit = path.length >= MULTITURN_MAX_ROUNDS
  const activeBase = importedBase ?? base

  const send = async (): Promise<void> => {
    if (busy || loading || projectBusy || latest === undefined) return
    if (reachedLimit) {
      setError(tt('multiturn.roundLimit'))
      return
    }
    const invalid = validateMultiTurnInstruction(instruction)
    if (invalid !== undefined) {
      setError(tt(invalid === 'empty' ? 'multiturn.empty' : 'multiturn.tooLong'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await api.generate(buildMultiTurnRequest(latest.image, instruction, activeBase))
      const resultImage = result.images[0]
      if (resultImage === undefined) throw new Error(tt('multiturn.noImage'))
      const round = createMultiTurnRound(instruction.trim(), resultImage, Date.now(), undefined, latest.id)
      setRounds(previous => appendMultiTurnBranch(previous, round))
      setActiveId(round.id)
      setInstruction('')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  const downloadZip = (): void => {
    if (zipBusy || projectBusy || path.length === 0) return
    setZipBusy(true)
    try {
      const files = path.flatMap((round, index) => {
        if (round.image.b64 === '') return []
        const binary = atob(round.image.b64)
        const data = new Uint8Array(binary.length)
        for (let cursor = 0; cursor < binary.length; cursor += 1) data[cursor] = binary.charCodeAt(cursor)
        return [{
          name: `turn-${String(index + 1).padStart(2, '0')}.${imageExtension(round.image.mime)}`,
          data,
        }]
      })
      if (files.length === 0) {
        setError(tt('multiturn.noImage'))
        return
      }
      const zip = createZipStore(files)
      downloadBlob(new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }), `dsh-imagegen-multiturn-${new Date().toISOString().slice(0, 10)}.zip`)
    } catch (caught) {
      setError(tt('multiturn.zipFailed', { error: errorMessage(caught) }))
    } finally {
      setZipBusy(false)
    }
  }

  const downloadAllBranches = (): void => {
    if (zipBusy || projectBusy || loading || rounds.length === 0) return
    setZipBusy(true)
    setError('')
    try {
      const archive = multiTurnBranchArchive(rounds, activeBase)
      const files = archive.files.map(file => ({ name: file.name, data: file.data }))
      files.push({
        name: 'manifest.json',
        data: new TextEncoder().encode(JSON.stringify(archive.manifest, null, 2)),
      })
      const zip = createZipStore(files)
      downloadBlob(new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }), `dsh-imagegen-multiturn-all-branches-${new Date().toISOString().slice(0, 10)}.zip`)
    } catch (caught) {
      const message = errorMessage(caught)
      setError(message === 'multiturn-no-image' ? tt('multiturn.noImage') : tt('multiturn.zipFailed', { error: message }))
    } finally {
      setZipBusy(false)
    }
  }

  const exportProject = (): void => {
    if (busy || loading || projectBusy || rounds.length === 0) return
    setError('')
    try {
      const text = exportMultiTurnProject(rounds, activeId, activeBase)
      downloadBlob(new Blob([text], { type: 'application/json' }), `dsh-imagegen-multiturn-project-${new Date().toISOString().slice(0, 10)}.json`)
    } catch (caught) {
      setError(tt('multiturn.projectImportFailed', { error: errorMessage(caught) }))
    }
  }

  const importProject = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file === undefined || busy || loading || projectBusy) return
    if (file.size > MULTITURN_PROJECT_MAX_BYTES) {
      setError(tt('multiturn.projectTooLarge'))
      return
    }
    setProjectBusy(true)
    setError('')
    try {
      const parsed = parseMultiTurnProject(await file.text())
      setRounds(parsed.rounds)
      setActiveId(parsed.activeId)
      setImportedBase(parsed.base)
      setInstruction('')
    } catch (caught) {
      const message = errorMessage(caught)
      setError(message === MULTITURN_PROJECT_ERRORS.invalid || message === MULTITURN_PROJECT_ERRORS.tooLarge
        ? tt(message === MULTITURN_PROJECT_ERRORS.invalid ? 'multiturn.projectInvalid' : 'multiturn.projectTooLarge')
        : tt('multiturn.projectImportFailed', { error: message }))
    } finally {
      setProjectBusy(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.form}>
        <header className={css.header}>
          <div>
            <h2 id={heading}>{tt('multiturn.title')}</h2>
            <p className={css.hint}>{tt('multiturn.hint')}</p>
          </div>
          <button type="button" className={css.secondary} onClick={onClose}>{tt('multiturn.close')}</button>
        </header>

        {leaves.length > 1 ? (
          <div className={css.branchRow}>
            <span>{tt('multiturn.branch')}</span>
            <select value={activeId ?? ''} onChange={event => { setActiveId(event.target.value) }}>
              {leaves.map((leaf, index) => (
                <option key={leaf.id} value={leaf.id}>{`${index + 1}. ${leaf.prompt || tt('multiturn.initial')}`.slice(0, 48)}</option>
              ))}
            </select>
            <button type="button" className={css.secondary} aria-pressed={comparing} disabled={busy || loading}
              onClick={() => { setCompare(value => !value); setSlider(false) }}>
              {tt(comparing ? 'multiturn.compareExit' : 'multiturn.compare')}
            </button>
            <button type="button" className={css.secondary} aria-pressed={sliding} disabled={busy || loading}
              onClick={() => { setSlider(value => !value); setCompare(false) }}>
              {tt(sliding ? 'multiturn.sliderExit' : 'multiturn.sliderCompare')}
            </button>
            <span className={css.notice}>{tt('multiturn.branchHint')}</span>
          </div>
        ) : null}

        <div ref={listRef} className={css.rounds} data-multiturn-rounds="" data-multiturn-compare={comparing ? '' : undefined} data-multiturn-slider={sliding ? '' : undefined}>
          {loading ? <p className={css.notice}>{tt('multiturn.loading')}</p> : null}
          {sliding && branchA !== undefined && branchB !== undefined ? (
            <div className={css.sliderBox} data-multiturn-ab="">
              <div className={css.sliderStage}>
                <img src={branchB.leaf.previewSrc} alt={tt('multiturn.sliderB')} />
                <img src={branchA.leaf.previewSrc} alt={tt('multiturn.sliderA')}
                  style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }} />
                <span className={css.sliderBadgeA}>A</span>
                <span className={css.sliderBadgeB}>B</span>
              </div>
              <input className={css.sliderRange} type="range" min={0} max={100} step={1} value={sliderPos}
                aria-label={tt('multiturn.sliderCompare')}
                onChange={event => { setSliderPos(Number(event.target.value)) }} />
              <div className={css.sliderControls}>
                <label className={css.sliderField}>A
                  <select value={sliderPair?.a ?? ''} onChange={event => { setSliderA(event.target.value) }}>
                    {branches.map((branch, index) => (
                      <option key={branch.leafId} value={branch.leafId}>{`${index + 1}. ${branch.leaf.prompt || tt('multiturn.initial')}`.slice(0, 48)}</option>
                    ))}
                  </select>
                </label>
                <label className={css.sliderField}>B
                  <select value={sliderPair?.b ?? ''} onChange={event => { setSliderB(event.target.value) }}>
                    {branches.map((branch, index) => (
                      <option key={branch.leafId} value={branch.leafId}>{`${index + 1}. ${branch.leaf.prompt || tt('multiturn.initial')}`.slice(0, 48)}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className={css.sliderActions}>
                <button type="button" className={css.secondary} disabled={busy || loading}
                  onClick={() => { if (sliderPair !== undefined) { setActiveId(sliderPair.a); setSlider(false); setCompare(false); inputRef.current?.focus() } }}>
                  {tt('multiturn.useA')}
                </button>
                <button type="button" className={css.secondary} disabled={busy || loading}
                  onClick={() => { if (sliderPair !== undefined) { setActiveId(sliderPair.b); setSlider(false); setCompare(false); inputRef.current?.focus() } }}>
                  {tt('multiturn.useB')}
                </button>
              </div>
              <p className={css.notice}>{tt('multiturn.sliderHint')}</p>
            </div>
          ) : comparing ? (
            <div className={css.compareGrid}>
              {branches.map((branch, branchIndex) => (
                <section key={branch.leafId} className={css.compareColumn} data-multiturn-branch={branchIndex}>
                  <header className={css.compareHead}>
                    <strong>{`${tt('multiturn.branch')} ${branchIndex + 1}`}</strong>
                    <button type="button" className={css.secondary} disabled={busy || loading}
                      onClick={() => { setActiveId(branch.leafId); setCompare(false); inputRef.current?.focus() }}>
                      {tt('multiturn.useBranch')}
                    </button>
                  </header>
                  {branch.path.map((round, index) => (
                    <article key={round.id} className={css.round} data-multiturn-round={index}
                      data-multiturn-active={round.id === branch.leafId ? '' : undefined}>
                      <div className={css.roundMeta}>
                        <strong>{index === 0 ? tt('multiturn.initial') : tt('multiturn.round', { n: index })}</strong>
                        <span>{round.image.model ?? ''}</span>
                      </div>
                      <img className={css.image} src={round.previewSrc} alt={round.prompt || tt('multiturn.initial')} />
                      {round.prompt === '' ? null : <p className={css.prompt}>{round.prompt}</p>}
                    </article>
                  ))}
                </section>
              ))}
            </div>
          ) : path.map((round, index) => (
            <article key={round.id} className={css.round} data-multiturn-round={index} data-multiturn-active={round.id === latest?.id ? '' : undefined}>
              <div className={css.roundMeta}>
                <strong>{index === 0 ? tt('multiturn.initial') : tt('multiturn.round', { n: index })}</strong>
                <span>{round.image.model ?? ''}</span>
              </div>
              <img className={css.image} src={round.previewSrc} alt={round.prompt || tt('multiturn.initial')} />
              {round.prompt === '' ? null : <p className={css.prompt}>{round.prompt}</p>}
              {round.id === latest?.id ? null : (
                <div className={css.roundActions}>
                  <button type="button" className={css.secondary} disabled={busy || loading}
                    onClick={() => { setActiveId(round.id); inputRef.current?.focus() }}>
                    {tt('multiturn.branchHere')}
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>

        {error === '' ? null : <p className={css.error} role="alert">{error}</p>}

        <div className={css.composer}>
          <textarea ref={inputRef} className={css.input} value={instruction} maxLength={2000}
            placeholder={tt('multiturn.placeholder')} disabled={busy || loading}
            onChange={event => { setInstruction(event.target.value) }}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                void send()
              }
            }} />
          <div className={css.actions}>
            <span className={css.counter}>{path.length}/{MULTITURN_MAX_ROUNDS}</span>
            <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }}
              onChange={event => { void importProject(event) }} />
            <button type="button" className={css.secondary} disabled={busy || loading || projectBusy || zipBusy}
              onClick={() => { fileRef.current?.click() }}>
              {tt('multiturn.importProject')}
            </button>
            {rounds.length === 0 ? null : (
              <button type="button" className={css.secondary} disabled={busy || loading || projectBusy}
                onClick={exportProject}>
                {tt('multiturn.exportProject')}
              </button>
            )}
            {path.length === 0 ? null : (
              <button type="button" className={css.secondary} disabled={zipBusy || projectBusy || busy || loading}
                onClick={downloadZip}>
                {tt('multiturn.downloadZip')}
              </button>
            )}
            {leaves.length <= 1 ? null : (
              <button type="button" className={css.secondary} disabled={zipBusy || projectBusy || busy || loading}
                onClick={downloadAllBranches}>
                {tt('multiturn.downloadAllBranches')}
              </button>
            )}
            {latest === undefined ? null : (
              <button type="button" className={css.secondary} disabled={busy || loading || projectBusy}
                onClick={() => { downloadImage(latest.image, 'dsh-image-multiturn') }}>
                {tt('multiturn.downloadLatest')}
              </button>
            )}
            <button type="button" className={css.primary} disabled={busy || loading || projectBusy || reachedLimit}
              onClick={() => { void send() }}>
              {busy ? tt('multiturn.sending') : tt('multiturn.send')}
            </button>
          </div>
          {reachedLimit ? <p className={css.notice}>{tt('multiturn.roundLimit')}</p> : null}
          <p className={css.notice}>{tt('multiturn.requestNote')}</p>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
