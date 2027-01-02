/**
 * Browser-side API client for the /api/dsh-imagegen route family. The only
 * data access path the panel uses — plain fetch, same origin.
 */

import { BACKUP_API, CANVAS_API, CANVAS_SKILL_API, CHANNEL_HEALTH_API, CONVERSATION_IMAGE_API, DATA_FOLDER_API, DATA_FOLDER_FILE_API, DATA_FOLDER_LIST_API, DIAGNOSTICS_API, GALLERY_API, GENERATE_API, HISTORY_API, INSPECT_API, LEGACY_IMPORT_API, PRIVACY_DETECT_API, PROMPT_ENHANCE_API, PROMPT_HISTORY_API, RECIPE_API, REVERSE_PROMPT_API, STORAGE_API, STORAGE_USAGE_API, TASK_API, TEMPLATE_FAVORITES_API, TEMPLATES_API, TRASH_API, UPDATE_API, USAGE_API, VIDEO_API, type BackupExportResult, type BackupFileInfo, type BackupRestoreResult, type BackupScope, type BackupSource, type DataFolderId, type DataFolderListing, type LegacyImportPreview, type LegacyImportResult, type PptRunRequest, type PptRuntimeStatus, type PromptVersion, type PromptVersionInput, type ImageRecipe, type ImageRecipeInput, type StorageUsage, type ReversePromptRequest, type CanvasAssetRef, type CanvasDocument, type CanvasFilePreview, type CanvasLayerPlan, type CanvasPeerPresencePayload, type CanvasPresencePayload, type CanvasPresencePeer, type CanvasSkillCatalog, type CanvasSkillConfigApplyRequest, type CanvasSkillConfigApplyResult, type CanvasSkillConfigSaveRequest, type CanvasSkillConfigSaveResult, type CanvasSkillInstallRequest, type CanvasSkillInstallResult, type CanvasSkillLibrary, type CanvasSkillRemoveResult, type CanvasSkillRunRequest, type CanvasSkillTask, type CanvasSummary, type DiagnosticEntry, type GenerateRequest, type GenerateResult, type GenerationTask, type GenerationTaskSummary, type HistoryCategory, type HistoryEntry, type HistoryEntryInput, type TemplateCase, type TemplateFavorite, type TemplateListResult, type TemplateRefreshResult, type TemplateSample, type TrashedEntry, type TrashKind, type UpdateInfo, type UsageCounters, type VideoEntry, type VideoGenerateRequest } from '../protocol.ts'
import { SHARE_API } from '../protocol.ts'
import type { ChannelHealthSummary } from '../channel-health.ts'
import { STORAGE_AUDIT_API, STORAGE_CLEAN_API, type StorageAudit, type StorageCleanAction, type StorageCleanResult } from '../protocol.ts'
import type { GalleryContents, GalleryFolderAction, GalleryOrganizeResult, GalleryPlacement, RemoteInviteCreateInput, RemoteInviteCreateResult, RemoteInviteDeviceUpdateInput, RemoteInviteOverview, RemoteInviteRevokeInput } from '../protocol.ts'
import { REMOTE_INVITE_API } from '../protocol.ts'
import { IMAGE_BED_API } from '../protocol.ts'
import type { ImageBedLink, ImageBedPublishResult } from '../protocol.ts'
import { AUDIT_API } from '../protocol.ts'
import type { AuditEvent } from '../protocol.ts'
import { API_GATEWAY_API } from '../protocol.ts'
import type { GatewayKeyCreateInput, GatewayKeyCreateResult, GatewayKeyOverview } from '../protocol.ts'
import type { GenerationQueueState } from '../protocol.ts'
import { activeImageGenLanguage } from './helpers.ts'
import type { ImageInspectMode, ImageInspectResult } from '../image-inspector.ts'
import type { PrivacyDetectResult } from '../privacy-detect.ts'

/** Fired when this client submits/retries/cancels a task so an idle poll loop wakes up. */
export const TASK_ACTIVITY_EVENT = 'dsh-imagegen:task-activity'

function notifyTaskActivity(): void {
  if (typeof document !== 'undefined') document.dispatchEvent(new Event(TASK_ACTIVITY_EVENT))
}

/** Error carrying the route's JSON error message. */
export class ImageGenApiError extends Error {
  /** Stable wire code from the host. */
  readonly code: string

  constructor(message: string, code = 'generate-failed') {
    super(message)
    this.name = 'ImageGenApiError'
    this.code = code
  }
}

/** Parse the { ok, ... } envelope or throw an ImageGenApiError. */
async function readEnvelope<T>(response: Response): Promise<T> {
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new ImageGenApiError(`HTTP ${response.status}: invalid JSON response`)
  }
  if (body === null || typeof body !== 'object') {
    throw new ImageGenApiError(`HTTP ${response.status}: malformed response`)
  }
  const record = body as { ok?: unknown; message?: unknown; code?: unknown }
  if (record.ok !== true) {
    throw new ImageGenApiError(
      typeof record.message === 'string' ? record.message : `HTTP ${response.status}`,
      typeof record.code === 'string' ? record.code : 'generate-failed',
    )
  }
  return body as T
}

/** The browser half's data entry point. */
export class ImageGenApi {
  async shareImage(image: Blob): Promise<string> {
    const response = await fetch(SHARE_API.upload, { method: 'POST', body: image })
    return (await readEnvelope<{ ok: true; link: string }>(response)).link
  }

  async testImageSharing(): Promise<void> {
    await readEnvelope<{ ok: true }>(await fetch(SHARE_API.test, { method: 'POST' }))
  }
  async pptRun(request: Omit<PptRunRequest, 'language'>): Promise<CanvasSkillTask> {
    const response = await fetch(CANVAS_SKILL_API.pptRun, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...request, language: activeImageGenLanguage() }) })
    return (await readEnvelope<{ ok: true; task: CanvasSkillTask }>(response)).task
  }

  async pptTasks(): Promise<CanvasSkillTask[]> {
    return (await readEnvelope<{ ok: true; tasks: CanvasSkillTask[] }>(await fetch(CANVAS_SKILL_API.pptTasks, { method: 'POST' }))).tasks
  }

  async pptRuntime(install = false): Promise<PptRuntimeStatus> {
    const response = await fetch(CANVAS_SKILL_API.pptRuntime, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ install }) })
    return (await readEnvelope<{ ok: true; runtime: PptRuntimeStatus }>(response)).runtime
  }

  /** Ask the host to check the latest stable GitHub Release. */
  async updateCheck(): Promise<UpdateInfo> {
    const response = await fetch(UPDATE_API.check, { method: 'POST' })
    const body = await readEnvelope<{ ok: true; update: UpdateInfo }>(response)
    return body.update
  }

  /** Ask the host to install a previously discovered Release. */
  async updateApply(version: string): Promise<{ updatedVersion: string; restartRequired: boolean }> {
    const response = await fetch(UPDATE_API.apply, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version }),
    })
    const body = await readEnvelope<{ ok: true; updatedVersion: string; restartRequired: boolean }>(response)
    return { updatedVersion: body.updatedVersion, restartRequired: body.restartRequired }
  }

  /** Forward one generate request to the host proxy. */
  async generate(request: GenerateRequest): Promise<GenerateResult> {
    const response = await fetch(GENERATE_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    })
    const body = await readEnvelope<{ ok: true; images: GenerateResult['images']; history?: HistoryEntry[]; historyError?: string; partialError?: string }>(response)
    return {
      images: body.images,
      ...body.history === undefined ? {} : { history: body.history },
      ...body.historyError === undefined ? {} : { historyError: body.historyError },
      ...body.partialError === undefined ? {} : { partialError: body.partialError },
    }
  }

  /** Ask the configured chat model to expand a concise image prompt. */
  async enhancePrompt(prompt: string): Promise<string> {
    const response = await fetch(PROMPT_ENHANCE_API.enhance, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt }),
    })
    const body = await readEnvelope<{ ok: true; prompt: string }>(response)
    return body.prompt
  }

  /** Polish one existing generation prompt through the configured chat model. */
  async polishPrompt(prompt: string): Promise<string> {
    const response = await fetch(PROMPT_ENHANCE_API.enhance, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt, mode: 'polish' }),
    })
    const body = await readEnvelope<{ ok: true; prompt: string }>(response)
    return body.prompt
  }

  /**
   * Reverse-engineer a generation prompt from already-uploaded images through
   * the configured vision chat model. The host owns the model, the detail and
   * output-language shaping; this only carries the request.
   */
  async reversePrompt(request: Omit<ReversePromptRequest, 'language'>): Promise<string> {
    const response = await fetch(REVERSE_PROMPT_API.run, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...request, language: activeImageGenLanguage() }),
    })
    const body = await readEnvelope<{ ok: true; prompt: string }>(response)
    return body.prompt
  }

  /** Stage a generated image as a durable reference for `/edit_image`. */
  async attachConversationImage(sessionId: string, dataUrl: string, name: string): Promise<void> {
    const response = await fetch(CONVERSATION_IMAGE_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, dataUrl, name }),
    })
    await readEnvelope<{ ok: true }>(response)
  }

  async promptVersions(): Promise<PromptVersion[]> {
    const response = await fetch(PROMPT_HISTORY_API.list, { method: 'POST' })
    return (await readEnvelope<{ ok: true; versions: PromptVersion[] }>(response)).versions
  }

  async promptVersionAdd(input: PromptVersionInput): Promise<PromptVersion[]> {
    const response = await fetch(PROMPT_HISTORY_API.add, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    return (await readEnvelope<{ ok: true; versions: PromptVersion[] }>(response)).versions
  }

  async promptVersionRemove(id: string): Promise<PromptVersion[]> {
    const response = await fetch(PROMPT_HISTORY_API.remove, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    return (await readEnvelope<{ ok: true; versions: PromptVersion[] }>(response)).versions
  }

  async promptVersionFavorite(id: string, favorite: boolean): Promise<PromptVersion[]> {
    const response = await fetch(PROMPT_HISTORY_API.favorite, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, favorite }),
    })
    return (await readEnvelope<{ ok: true; versions: PromptVersion[] }>(response)).versions
  }

  async promptVersionClear(): Promise<void> {
    const response = await fetch(PROMPT_HISTORY_API.clear, { method: 'POST' })
    await readEnvelope<{ ok: true }>(response)
  }

  async recipes(): Promise<ImageRecipe[]> {
    const response = await fetch(RECIPE_API.list, { method: 'POST' })
    return (await readEnvelope<{ ok: true; recipes: ImageRecipe[] }>(response)).recipes
  }

  async recipeSave(input: ImageRecipeInput): Promise<{ recipe: ImageRecipe; recipes: ImageRecipe[] }> {
    const response = await fetch(RECIPE_API.save, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recipe: input }),
    })
    const body = await readEnvelope<{ ok: true; recipe: ImageRecipe; recipes: ImageRecipe[] }>(response)
    return { recipe: body.recipe, recipes: body.recipes }
  }

  async recipeRemove(id: string): Promise<ImageRecipe[]> {
    const response = await fetch(RECIPE_API.remove, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    return (await readEnvelope<{ ok: true; recipes: ImageRecipe[] }>(response)).recipes
  }

  /** Measure the local imagegen data directory by feature. */
  async storageUsage(): Promise<StorageUsage> {
    const response = await fetch(STORAGE_USAGE_API, { method: 'POST' })
    return (await readEnvelope<{ ok: true; usage: StorageUsage }>(response)).usage
  }

  /** List backup archives in the phone download folder and the plugin's backup folder. */
  async backupList(): Promise<BackupFileInfo[]> {
    const response = await fetch(BACKUP_API.list, { method: 'GET', cache: 'no-store' })
    return (await readEnvelope<{ ok: true; files: BackupFileInfo[] }>(response)).files
  }

  /** Export user data as a ZIP archive and return where it was written. */
  async backupExport(scope: BackupScope): Promise<BackupExportResult> {
    const response = await fetch(BACKUP_API.export, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scope }),
    })
    return (await readEnvelope<{ ok: true; result: BackupExportResult }>(response)).result
  }

  /** Restore one listed backup, replacing current data after a pre-restore snapshot. */
  async backupRestore(source: BackupSource, name: string): Promise<BackupRestoreResult> {
    const response = await fetch(BACKUP_API.restore, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source, name }),
    })
    return (await readEnvelope<{ ok: true; result: BackupRestoreResult }>(response)).result
  }

  /** Inspect the legacy shanliuling/dsh-image-gen gallery mirror. */
  async legacyImportPreview(): Promise<LegacyImportPreview> {
    const response = await fetch(LEGACY_IMPORT_API, { method: 'GET' })
    return (await readEnvelope<{ ok: true; preview: LegacyImportPreview }>(response)).preview
  }

  /** Import legacy gallery records into the current history and gallery. */
  async legacyImportRun(): Promise<LegacyImportResult> {
    const response = await fetch(LEGACY_IMPORT_API, { method: 'POST' })
    return (await readEnvelope<{ ok: true; result: LegacyImportResult }>(response)).result
  }

  /** Audit thumbnails, orphaned files and recycle-bin ages before cleanup. */
  async storageAudit(days?: number): Promise<StorageAudit> {
    const response = await fetch(STORAGE_AUDIT_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(days === undefined ? {} : { days }),
    })
    return (await readEnvelope<{ ok: true; audit: StorageAudit }>(response)).audit
  }

  /** Run one explicit storage cleanup action. */
  async storageClean(action: StorageCleanAction, days?: number): Promise<StorageCleanResult> {
    const response = await fetch(STORAGE_CLEAN_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, ...days === undefined ? {} : { days } }),
    })
    return (await readEnvelope<{ ok: true; result: StorageCleanResult }>(response)).result
  }

  async taskSubmit(request: GenerateRequest): Promise<GenerationTask> {
    const response = await fetch(TASK_API.submit, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) })
    const { task } = await readEnvelope<{ ok: true; task: GenerationTask }>(response)
    notifyTaskActivity()
    return task
  }

  async taskList(): Promise<GenerationQueueState> {
    const response = await fetch(TASK_API.list, { method: 'POST' })
    const { tasks, paused, concurrency } = await readEnvelope<{ ok: true; tasks: GenerationTaskSummary[]; paused: boolean; concurrency: number }>(response)
    return { tasks, paused, concurrency }
  }

  /** Fetch one task with its reference image and completed result payload. */
  async taskGet(id: string): Promise<GenerationTask> {
    const response = await fetch(TASK_API.get, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
    return (await readEnvelope<{ ok: true; task: GenerationTask }>(response)).task
  }

  async taskCancel(id: string): Promise<GenerationTask> {
    const response = await fetch(TASK_API.cancel, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
    const { task } = await readEnvelope<{ ok: true; task: GenerationTask }>(response)
    notifyTaskActivity()
    return task
  }

  async taskRetry(id: string): Promise<GenerationTask> {
    const response = await fetch(TASK_API.retry, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
    const { task } = await readEnvelope<{ ok: true; task: GenerationTask }>(response)
    notifyTaskActivity()
    return task
  }

  async taskPause(): Promise<void> {
    const response = await fetch(TASK_API.pause, { method: 'POST' })
    await readEnvelope<{ ok: true; paused: boolean }>(response)
  }

  async taskResume(): Promise<void> {
    const response = await fetch(TASK_API.resume, { method: 'POST' })
    await readEnvelope<{ ok: true; paused: boolean }>(response)
    notifyTaskActivity()
  }

  async taskClear(): Promise<number> {
    const response = await fetch(TASK_API.clear, { method: 'POST' })
    return (await readEnvelope<{ ok: true; removed: number }>(response)).removed
  }

  async taskPromote(id: string): Promise<void> {
    const response = await fetch(TASK_API.promote, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
    await readEnvelope<{ ok: true }>(response)
    notifyTaskActivity()
  }

  /**
   * The retained record of upstream attempts (#38). Read after a failure to
   * see which address was called, what came back, and how long it took.
   */
  async diagnosticsList(): Promise<DiagnosticEntry[]> {
    const response = await fetch(DIAGNOSTICS_API.list, { method: 'POST' })
    return (await readEnvelope<{ ok: true; entries: DiagnosticEntry[] }>(response)).entries
  }

  /** Drop the retained attempts. */
  async diagnosticsClear(): Promise<void> {
    const response = await fetch(DIAGNOSTICS_API.clear, { method: 'POST' })
    await readEnvelope<{ ok: true }>(response)
  }

  /** List the host-persisted history (newest first). */
  async historyList(): Promise<HistoryEntry[]> {
    const response = await fetch(HISTORY_API.list, { method: 'POST' })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)
    return body.entries
  }

  /** Remove one history entry by id. */
  async historyRemove(id: string): Promise<HistoryEntry[]> {
    const response = await fetch(HISTORY_API.remove, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)
    return body.entries
  }

  /** Remove several history entries in one request. */
  async historyRemoveMany(ids: readonly string[]): Promise<HistoryEntry[]> {
    const response = await fetch(HISTORY_API.remove, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids }),
    })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)
    return body.entries
  }

  /** Clear the entire history. */
  async historyClear(): Promise<HistoryEntry[]> {
    const response = await fetch(HISTORY_API.clear, { method: 'POST' })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)
    return body.entries
  }

  /** List the user-created folders shown above the history list. */
  async historyCategories(): Promise<HistoryCategory[]> {
    const response = await fetch(HISTORY_API.categories, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'list' }),
    })
    const body = await readEnvelope<{ ok: true; categories: HistoryCategory[] }>(response)
    return body.categories
  }

  /** Create a category; the host mints its stable id. */
  async historyCreateCategory(name: string, parentId: string | null = null): Promise<{ categories: HistoryCategory[]; category: HistoryCategory }> {
    const response = await fetch(HISTORY_API.categories, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'create', name, parentId }),
    })
    const body = await readEnvelope<{ ok: true; categories: HistoryCategory[]; category: HistoryCategory }>(response)
    return { categories: body.categories, category: body.category }
  }

  async historyRenameCategory(id: string, name: string): Promise<HistoryCategory[]> {
    const response = await fetch(HISTORY_API.categories, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'rename', id, name }),
    })
    const body = await readEnvelope<{ ok: true; categories: HistoryCategory[] }>(response)
    return body.categories
  }

  async historyDeleteCategory(id: string): Promise<{ categories: HistoryCategory[]; entries: HistoryEntry[] }> {
    const response = await fetch(HISTORY_API.categories, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'delete', id }),
    })
    const body = await readEnvelope<{ ok: true; categories: HistoryCategory[]; entries: HistoryEntry[] }>(response)
    return { categories: body.categories, entries: body.entries }
  }

  /** Move history rows into a category, or null to return them to All. */
  async historyAssignCategories(ids: string[], categoryId: string | null): Promise<HistoryEntry[]> {
    const response = await fetch(HISTORY_API.assign, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids, categoryId }),
    })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)
    return body.entries
  }

  /** Rename the display title of a whole history group; empty resets to the prompt. */
  async historyRenameTitle(ids: string[], title: string): Promise<HistoryEntry[]> {
    const response = await fetch(HISTORY_API.title, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids, title }),
    })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)
    return body.entries
  }

  /** Upload one browser-generated small JPEG thumbnail to the host cache. */
  async saveThumbnail(kind: 'history' | 'gallery', file: string, dataUrl: string): Promise<string | undefined> {
    const base = kind === 'history' ? HISTORY_API.thumbnail : GALLERY_API.thumbnail
    const response = await fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file, dataUrl }),
    })
    const body = await readEnvelope<{ ok: true; url: string }>(response)
    return body.url
  }

  /** List the host-persisted gallery (newest first). */
  async galleryList(): Promise<HistoryEntry[]> {
    return (await this.galleryContents()).entries
  }

  async galleryContents(): Promise<GalleryContents> {
    const response = await fetch(GALLERY_API.list, { method: 'POST' })
    const { entries, folders = [] } = await readEnvelope<GalleryContents & { ok: true }>(response)
    return { entries, folders }
  }

  /** Save one image or use an existing content-identical asset. */
  async galleryAppend(entry: HistoryEntryInput, placement?: GalleryPlacement): Promise<{ entries: HistoryEntry[]; added: boolean }> {
    const response = await fetch(GALLERY_API.append, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entry, placement }),
    })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[]; added: boolean }>(response)
    return { entries: body.entries, added: body.added }
  }

  async galleryUpdateFolders(action: GalleryFolderAction): Promise<GalleryContents> {
    const response = await fetch(GALLERY_API.folders, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(action),
    })
    const { entries, folders } = await readEnvelope<GalleryContents & { ok: true }>(response)
    return { entries, folders }
  }

  /** Remove one gallery entry by id. */
  async galleryRemove(id: string): Promise<HistoryEntry[]> {
    const response = await fetch(GALLERY_API.remove, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)
    return body.entries
  }

  /** Clear the entire gallery. */
  async galleryClear(): Promise<HistoryEntry[]> {
    const response = await fetch(GALLERY_API.clear, { method: 'POST' })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)
    return body.entries
  }

  /** Host-computed run/image counters for the usage + cost panel. */
  async usage(): Promise<UsageCounters> {
    const body = await readEnvelope<{ ok: true; usage: UsageCounters }>(await fetch(USAGE_API, { method: 'POST' }))
    return body.usage
  }

  /** List soft-deleted history and gallery entries, newest deletion first. */
  async trashList(): Promise<TrashedEntry[]> {
    const body = await readEnvelope<{ ok: true; entries: TrashedEntry[] }>(await fetch(TRASH_API.list, { method: 'POST' }))
    return body.entries
  }

  /** Restore trashed entries; returns the restored active rows and remaining trash. */
  async trashRestore(kind: TrashKind, ids: readonly string[]): Promise<{ restored: HistoryEntry[]; entries: TrashedEntry[] }> {
    const response = await fetch(TRASH_API.restore, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, ids }),
    })
    const body = await readEnvelope<{ ok: true; restored: HistoryEntry[]; entries: TrashedEntry[] }>(response)
    return { restored: body.restored, entries: body.entries }
  }

  /** Permanently delete trashed entries; returns the remaining trash. */
  async trashPurge(kind: TrashKind, ids: readonly string[]): Promise<TrashedEntry[]> {
    const response = await fetch(TRASH_API.purge, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, ids }),
    })
    const body = await readEnvelope<{ ok: true; entries: TrashedEntry[] }>(response)
    return body.entries
  }

  /** Permanently empty one kind of trash; returns the remaining trash. */
  async trashEmpty(kind: TrashKind): Promise<TrashedEntry[]> {
    const response = await fetch(TRASH_API.empty, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind }),
    })
    const body = await readEnvelope<{ ok: true; entries: TrashedEntry[] }>(response)
    return body.entries
  }

  async gallerySetTags(id: string, tags: string[]): Promise<HistoryEntry[]> {
    const response = await fetch(GALLERY_API.tags, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, tags }) })
    return (await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)).entries
  }

  /** Save (or clear) OCR text on a gallery entry so the gallery search can match it. */
  async gallerySetOcr(id: string, text: string): Promise<HistoryEntry[]> {
    const response = await fetch(GALLERY_API.ocr, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, text }) })
    return (await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)).entries
  }

  async gallerySetVisibility(id: string, visible: boolean): Promise<HistoryEntry[]> {
    const response = await fetch(GALLERY_API.visibility, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, visible }) })
    return (await readEnvelope<{ ok: true; entries: HistoryEntry[] }>(response)).entries
  }

  /** Ask the host's vision model to suggest tags for a few gallery entries. */
  async galleryOrganize(ids: string[], language: string): Promise<GalleryOrganizeResult & { entries: HistoryEntry[] }> {
    const response = await fetch(GALLERY_API.organize, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids, language }) })
    const body = await readEnvelope<{ ok: true; entries: HistoryEntry[] } & GalleryOrganizeResult>(response)
    return { updated: body.updated, failed: body.failed, entries: body.entries }
  }

  /** Run AI quality/OCR inspection on a data URL or gallery entry. */
  async inspectImage(input: { dataUrl?: string; galleryId?: string; prompt?: string; mode?: ImageInspectMode }): Promise<ImageInspectResult> {
    const response = await fetch(INSPECT_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, language: activeImageGenLanguage() }) })
    const body = await readEnvelope<{ ok: true; result: ImageInspectResult }>(response)
    return body.result
  }

  /** Detect privacy regions (faces, ID cards, plates, sensitive text) for redaction. */
  async detectPrivacy(input: { dataUrl?: string; galleryId?: string; hint?: string }): Promise<PrivacyDetectResult> {
    const response = await fetch(PRIVACY_DETECT_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, language: activeImageGenLanguage() }) })
    const body = await readEnvelope<{ ok: true; result: PrivacyDetectResult }>(response)
    return body.result
  }

  /** Saved videos generated by the video studio (newest first). */
  async videoList(): Promise<VideoEntry[]> {
    const response = await fetch(VIDEO_API.list, { method: 'POST' })
    return (await readEnvelope<{ ok: true; videos: VideoEntry[] }>(response)).videos
  }

  /** Submit one video generation job to the host and keep its saved entry. */
  async videoGenerate(request: VideoGenerateRequest): Promise<{ entry: VideoEntry; videos: VideoEntry[] }> {
    const response = await fetch(VIDEO_API.generate, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    })
    const body = await readEnvelope<{ ok: true; entry: VideoEntry; videos: VideoEntry[] }>(response)
    return { entry: body.entry, videos: body.videos }
  }

  async videoRemove(id: string): Promise<VideoEntry[]> {
    const response = await fetch(VIDEO_API.remove, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    return (await readEnvelope<{ ok: true; videos: VideoEntry[] }>(response)).videos
  }

  /** Recent per-channel latency/success stats collected in host memory. */
  async channelHealth(): Promise<ChannelHealthSummary[]> {
    const response = await fetch(CHANNEL_HEALTH_API, { method: 'GET', cache: 'no-store' })
    return (await readEnvelope<{ ok: true; channels: ChannelHealthSummary[] }>(response)).channels
  }

  async canvasList(): Promise<CanvasSummary[]> {
    const response = await fetch(CANVAS_API.list, { method: 'POST' })
    return (await readEnvelope<{ ok: true; projects: CanvasSummary[] }>(response)).projects
  }

  async canvasCreate(title?: string): Promise<CanvasDocument> {
    const response = await fetch(CANVAS_API.create, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title }) })
    return (await readEnvelope<{ ok: true; document: CanvasDocument }>(response)).document
  }

  async canvasRead(id: string): Promise<CanvasDocument> {
    const response = await fetch(CANVAS_API.read, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
    return (await readEnvelope<{ ok: true; document: CanvasDocument }>(response)).document
  }

  async canvasSave(document: CanvasDocument, expectedRevision: number): Promise<CanvasDocument> {
    const response = await fetch(CANVAS_API.save, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ document, expectedRevision }) })
    return (await readEnvelope<{ ok: true; document: CanvasDocument }>(response)).document
  }

  async canvasRemove(id: string): Promise<CanvasSummary[]> {
    const response = await fetch(CANVAS_API.remove, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
    return (await readEnvelope<{ ok: true; projects: CanvasSummary[] }>(response)).projects
  }

  async canvasFavorite(id: string, favorite: boolean): Promise<CanvasSummary[]> {
    const response = await fetch(CANVAS_API.favorite, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, favorite }) })
    return (await readEnvelope<{ ok: true; projects: CanvasSummary[] }>(response)).projects
  }

  /** Mirror the active canvas and selection so Agent tools can read them. */
  async canvasPresence(payload: CanvasPresencePayload | null, clientId?: string): Promise<void> {
    const response = await fetch(CANVAS_API.presence, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload === null ? { clear: true, ...(clientId !== undefined ? { clientId } : {}) } : payload) })
    await readEnvelope<{ ok: true }>(response)
  }

  /** Lightweight presence heartbeat for the collaborative canvas. */
  async canvasHeartbeat(payload: CanvasPeerPresencePayload, clear = false): Promise<void> {
    const response = await fetch(CANVAS_API.presence, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(clear ? { clear: true, clientId: payload.clientId } : payload), keepalive: true })
    await readEnvelope<{ ok: true }>(response)
  }

  /** Active collaborators on one canvas. */
  async canvasPeers(documentId: string): Promise<CanvasPresencePeer[]> {
    const response = await fetch(CANVAS_API.presenceList, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ documentId }) })
    return (await readEnvelope<{ ok: true; peers: CanvasPresencePeer[] }>(response)).peers
  }

  async canvasUpload(dataUrl: string, width: number, height: number, meta: { origin?: string; originId?: string; entryId?: string; imageIndex?: number } = {}): Promise<CanvasAssetRef> {
    const response = await fetch(CANVAS_API.assetUpload, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dataUrl, width, height, ...meta }) })
    return (await readEnvelope<{ ok: true; asset: CanvasAssetRef }>(response)).asset
  }

  async canvasImport(source: 'history' | 'gallery', entryId: string, imageIndex: number, width: number, height: number): Promise<CanvasAssetRef> {
    const response = await fetch(CANVAS_API.assetImport, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source, entryId, imageIndex, width, height }) })
    return (await readEnvelope<{ ok: true; asset: CanvasAssetRef }>(response)).asset
  }

  /** Ask the host's chat model to decompose one image into editable layers. */
  async canvasLayers(image: string): Promise<CanvasLayerPlan> {
    const response = await fetch(CANVAS_API.layers, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image }) })
    return (await readEnvelope<{ ok: true; plan: CanvasLayerPlan }>(response)).plan
  }

  /**
   * Upload one arbitrary file for a canvas file node. The File object travels
   * as the raw request body (no base64 inflation) with its name in the query
   * and its type in the content-type header.
   */
  async canvasFileUpload(file: File): Promise<CanvasAssetRef> {
    const response = await fetch(`${CANVAS_API.fileUpload}?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'content-type': file.type === '' ? 'application/octet-stream' : file.type },
      body: file,
    })
    return (await readEnvelope<{ ok: true; asset: CanvasAssetRef }>(response)).asset
  }

  /**
   * Ask the host for one canvas file node's readable content. Media types come
   * back as an inline URL; text, spreadsheets, office documents and archives
   * come back decoded and bounded.
   */
  async canvasFilePreview(asset: { assetId: string; name?: string; mime?: string }): Promise<CanvasFilePreview> {
    const response = await fetch(CANVAS_API.filePreview, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(asset),
    })
    return (await readEnvelope<{ ok: true; preview: CanvasFilePreview }>(response)).preview
  }

  /** Read the skill catalog offered to canvas nodes. */
  async canvasSkillsList(): Promise<CanvasSkillCatalog> {
    const response = await fetch(CANVAS_SKILL_API.list, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ language: activeImageGenLanguage() }),
    })
    const body = await readEnvelope<{ ok: true } & CanvasSkillCatalog>(response)
    return {
      skills: body.skills,
      agentAvailable: body.agentAvailable,
      registryAvailable: body.registryAvailable,
      installed: body.installed ?? [],
      // The deck driver selection must survive this rebuild, or the PPT
      // workspace falls back to the agent-only gate and disables its button for
      // a pipeline that is actually ready to run.
      ...body.deckExecution === undefined ? {} : { deckExecution: body.deckExecution },
      ...body.reason === undefined ? {} : { reason: body.reason },
    }
  }

  /** Inspect the local skill library (`~/.dsh/skills`). */
  async canvasSkillLibrary(): Promise<CanvasSkillLibrary> {
    const response = await fetch(CANVAS_SKILL_API.library, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ language: activeImageGenLanguage() }),
    })
    return (await readEnvelope<{ ok: true; library: CanvasSkillLibrary }>(response)).library
  }

  /** Install skills from URLs and/or an archive asset uploaded to the canvas. */
  async canvasSkillInstall(request: CanvasSkillInstallRequest): Promise<CanvasSkillInstallResult> {
    const response = await fetch(CANVAS_SKILL_API.install, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...request, language: activeImageGenLanguage() }),
    })
    return await readEnvelope<CanvasSkillInstallResult>(response)
  }

  /** Remove one installed skill. */
  async canvasSkillRemove(name: string): Promise<CanvasSkillRemoveResult> {
    const response = await fetch(CANVAS_SKILL_API.remove, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, language: activeImageGenLanguage() }),
    })
    return await readEnvelope<CanvasSkillRemoveResult>(response)
  }

  /** Save the values one skill's own declaration asked for. */
  async canvasSkillConfigSave(request: CanvasSkillConfigSaveRequest): Promise<CanvasSkillConfigSaveResult> {
    const response = await fetch(CANVAS_SKILL_API.configSave, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...request, language: activeImageGenLanguage() }),
    })
    return await readEnvelope<CanvasSkillConfigSaveResult>(response)
  }

  /** Run a skill declaration's `apply` steps (its CLI or a config file). */
  async canvasSkillConfigApply(request: CanvasSkillConfigApplyRequest): Promise<CanvasSkillConfigApplyResult> {
    const response = await fetch(CANVAS_SKILL_API.configApply, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...request, language: activeImageGenLanguage() }),
    })
    return await readEnvelope<CanvasSkillConfigApplyResult>(response)
  }

  /** Queue one skill run; the task is polled through {@link canvasSkillTask}. */
  async canvasSkillRun(request: CanvasSkillRunRequest): Promise<CanvasSkillTask> {
    const response = await fetch(CANVAS_SKILL_API.run, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...request, language: activeImageGenLanguage() }),
    })
    return (await readEnvelope<{ ok: true; task: CanvasSkillTask }>(response)).task
  }

  /** One skill-run snapshot. */
  async canvasSkillTask(taskId: string): Promise<CanvasSkillTask> {
    const response = await fetch(CANVAS_SKILL_API.task, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ taskId, language: activeImageGenLanguage() }),
    })
    return (await readEnvelope<{ ok: true; task: CanvasSkillTask }>(response)).task
  }

  /** Unfinished skill runs of one canvas (rebuilds run cards after a reload). */
  async canvasSkillTasks(canvasId: string): Promise<CanvasSkillTask[]> {
    const response = await fetch(CANVAS_SKILL_API.task, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ canvasId, language: activeImageGenLanguage() }),
    })
    return (await readEnvelope<{ ok: true; tasks: CanvasSkillTask[] }>(response)).tasks
  }

  /** Ask the host to cancel a queued or running skill run. */
  async canvasSkillCancel(taskId: string): Promise<boolean> {
    const response = await fetch(CANVAS_SKILL_API.cancel, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ taskId, language: activeImageGenLanguage() }),
    })
    return (await readEnvelope<{ ok: true; cancelled: boolean }>(response)).cancelled
  }

  /** Fetch one template source's list (bundled snapshot or refreshed copy). */
  async templatesList(sourceId: string): Promise<TemplateListResult> {
    const response = await fetch(TEMPLATES_API.list, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: sourceId }) })
    const body = await readEnvelope<TemplateListResult & { ok: true }>(response)
    return {
      sourceId: body.sourceId,
      cases: body.cases,
      total: body.total,
      origin: body.origin,
      repository: body.repository,
      fetchedAt: body.fetchedAt,
    }
  }

  /** Re-download one template source's list from its upstream mirror (host-side). */
  async templatesRefresh(sourceId: string): Promise<TemplateRefreshResult> {
    const response = await fetch(TEMPLATES_API.refresh, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: sourceId }) })
    const body = await readEnvelope<TemplateRefreshResult & { ok: true }>(response)
    return { sourceId: body.sourceId, total: body.total, fetchedAt: body.fetchedAt }
  }

  /** Draw random cases across every source (studio inspiration wall). */
  async templatesSample(count: number): Promise<TemplateSample[]> {
    const response = await fetch(TEMPLATES_API.sample, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ count }) })
    return (await readEnvelope<{ ok: true; samples: TemplateSample[] }>(response)).samples
  }

  /** List the host-persisted template favorites. */
  async favoritesList(): Promise<TemplateFavorite[]> {
    const response = await fetch(TEMPLATE_FAVORITES_API.list, { method: 'POST' })
    return (await readEnvelope<{ ok: true; favorites: TemplateFavorite[] }>(response)).favorites
  }

  /** Reveal one of the host data folders in the OS file manager. */
  async openDataFolder(folder: 'history' | 'gallery' | 'root' = 'root'): Promise<{ opened: boolean; path: string; message?: string }> {
    const response = await fetch(DATA_FOLDER_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ folder }) })
    const body = await readEnvelope<{ ok: true; opened?: boolean; path: string; message?: string }>(response)
    return { opened: body.opened !== false, path: body.path, ...(body.message === undefined ? {} : { message: body.message }) }
  }

  /** List the data directory in-app when no OS file manager launcher is available. */
  async dataFolderList(folder: DataFolderId, relativePath = ''): Promise<DataFolderListing> {
    const response = await fetch(DATA_FOLDER_LIST_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ folder, path: relativePath }),
    })
    const body = await readEnvelope<{ ok: true } & DataFolderListing>(response)
    return { path: body.path, relativePath: body.relativePath, entries: body.entries, truncated: body.truncated }
  }

  /** Download URL for one file inside a supported data folder. */
  dataFolderFileUrl(folder: DataFolderId, relativePath: string): string {
    const params = new URLSearchParams({ folder, path: relativePath })
    return `${DATA_FOLDER_FILE_API}?${params.toString()}`
  }

  /** Probe the configured S3-compatible object storage with a small upload. */
  async storageTest(): Promise<{ ok: boolean; ms?: number; key?: string; message?: string }> {
    const response = await fetch(STORAGE_API.test, { method: 'POST' })
    return await readEnvelope<{ ok: true; ms: number; key: string }>(response)
  }

  /** Star one template (the host keeps a full case snapshot). */
  async favoritesAdd(sourceId: string, item: TemplateCase): Promise<TemplateFavorite[]> {
    const response = await fetch(TEMPLATE_FAVORITES_API.add, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: sourceId, case: item }),
    })
    return (await readEnvelope<{ ok: true; favorites: TemplateFavorite[] }>(response)).favorites
  }

  /** Unstar one template by its favorites key. */
  async favoritesRemove(key: string): Promise<TemplateFavorite[]> {
    const response = await fetch(TEMPLATE_FAVORITES_API.remove, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key }),
    })
    return (await readEnvelope<{ ok: true; favorites: TemplateFavorite[] }>(response)).favorites
  }

  /** List remote-access invitations and redeemed devices (owner only). */
  async remoteInvites(): Promise<RemoteInviteOverview> {
    const response = await fetch(REMOTE_INVITE_API.overview, { method: 'GET', cache: 'no-store' })
    const body = await readEnvelope<{ ok: true } & RemoteInviteOverview>(response)
    return { invites: body.invites, devices: body.devices, trustedHost: body.trustedHost, audit: body.audit ?? [] }
  }

  /** Create one invite; the raw code is only returned by this call. */
  async remoteInviteCreate(input: RemoteInviteCreateInput): Promise<RemoteInviteCreateResult> {
    const response = await fetch(REMOTE_INVITE_API.create, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    const body = await readEnvelope<{ ok: true } & RemoteInviteCreateResult>(response)
    return { invite: body.invite, code: body.code, overview: body.overview }
  }

  /** Revoke one invite (and its devices) or one device. */
  async remoteInviteRevoke(input: RemoteInviteRevokeInput): Promise<RemoteInviteOverview> {
    const response = await fetch(REMOTE_INVITE_API.revoke, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    const body = await readEnvelope<{ ok: true; overview: RemoteInviteOverview }>(response)
    return body.overview
  }

  /** Pause/resume a device or override its per-device generation limits. */
  async remoteInviteUpdateDevice(input: RemoteInviteDeviceUpdateInput): Promise<RemoteInviteOverview> {
    const response = await fetch(REMOTE_INVITE_API.device, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    const body = await readEnvelope<{ ok: true; overview: RemoteInviteOverview }>(response)
    return body.overview
  }

  /** List API gateway keys (owner only; secrets are never returned). */
  async gatewayKeys(): Promise<GatewayKeyOverview> {
    const response = await fetch(API_GATEWAY_API.keys, { method: 'POST' })
    const body = await readEnvelope<{ ok: true } & GatewayKeyOverview>(response)
    return { keys: body.keys, trustedHost: body.trustedHost }
  }

  /** Create one API gateway key; the raw secret is only returned by this call. */
  async gatewayKeyCreate(input: GatewayKeyCreateInput): Promise<GatewayKeyCreateResult> {
    const response = await fetch(API_GATEWAY_API.keyCreate, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    const body = await readEnvelope<{ ok: true } & GatewayKeyCreateResult>(response)
    return { key: body.key, record: body.record, overview: body.overview }
  }

  /** Revoke one API gateway key. */
  async gatewayKeyRevoke(id: string): Promise<GatewayKeyOverview> {
    const response = await fetch(API_GATEWAY_API.keyRevoke, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    const body = await readEnvelope<{ ok: true } & GatewayKeyOverview>(response)
    return { keys: body.keys, trustedHost: body.trustedHost }
  }

  /** List published self-hosted image-bed links. */
  async imageBedList(): Promise<ImageBedLink[]> {
    const response = await fetch(IMAGE_BED_API.list, { method: 'POST' })
    const body = await readEnvelope<{ ok: true; images: ImageBedLink[] }>(response)
    return body.images
  }

  /** Publish an image (data URL) to the self-hosted image bed. */
  async imageBedPublish(input: { dataUrl: string; title?: string }): Promise<ImageBedPublishResult> {
    const response = await fetch(IMAGE_BED_API.publish, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
    const body = await readEnvelope<{ ok: true } & ImageBedPublishResult>(response)
    return { record: body.record, url: body.url }
  }

  /** Revoke one image-bed link. */
  async imageBedRevoke(token: string): Promise<void> {
    const response = await fetch(IMAGE_BED_API.revoke, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    await readEnvelope<{ ok: true }>(response)
  }

  /** List recent team audit events (newest first). */
  async auditList(limit?: number): Promise<AuditEvent[]> {
    const response = await fetch(AUDIT_API.list, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(limit === undefined ? {} : { limit }),
    })
    const body = await readEnvelope<{ ok: true; events: AuditEvent[] }>(response)
    return body.events
  }

  /** Clear the team audit log. */
  async auditClear(): Promise<number> {
    const response = await fetch(AUDIT_API.clear, { method: 'POST' })
    const body = await readEnvelope<{ ok: true; cleared: number }>(response)
    return body.cleared
  }
}
