/**
 * Wire contract shared by the host and client halves of dsh-imagegen: the
 * settings namespace, the route paths, and the generate payload/result shapes.
 * Pure types + constants 鈥?safe for the client bundle to inline.
 */

/** Settings namespace this plugin owns (host settings seam + bridge). */
export const IMAGEGEN_SETTINGS_NAMESPACE = 'dsh-imagegen'

/** Published package version shared by the host updater and the client UI. */
export const PLUGIN_VERSION = '1.85.0'

/** Same-origin route family, with profile-controlled host-authenticated remote access. */
export const SETTINGS_API = {
  describe: '/api/dsh-imagegen/settings/describe',
  mutate: '/api/dsh-imagegen/settings/mutate',
} as const

/** Subscription account login and status routes. */
export const SUBSCRIPTION_API = {
  status: '/api/dsh-imagegen/subscription/status',
  login: '/api/dsh-imagegen/subscription/login',
} as const

/**
 * Remote guest access: owner management routes plus the anonymous invite
 * portal. Redeeming a code issues an HttpOnly device cookie; guest routes
 * enforce that cookie and the profile-level trusted-host opt-in themselves.
 */
export const REMOTE_INVITE_API = {
  overview: '/api/dsh-imagegen/remote-invites',
  create: '/api/dsh-imagegen/remote-invites/create',
  revoke: '/api/dsh-imagegen/remote-invites/revoke',
  device: '/api/dsh-imagegen/remote-invites/device',
  portal: '/api/dsh-imagegen/invite',
  redeem: '/api/dsh-imagegen/invite/redeem',
  session: '/api/dsh-imagegen/invite/session',
  generate: '/api/dsh-imagegen/invite/generate',
  image: '/api/dsh-imagegen/invite/image',
  galleryZip: '/api/dsh-imagegen/invite/gallery.zip',
  manage: '/api/dsh-imagegen/invite/manage',
  manageCreate: '/api/dsh-imagegen/invite/manage/create',
  manageRevoke: '/api/dsh-imagegen/invite/manage/revoke',
  manageDevice: '/api/dsh-imagegen/invite/manage/device',
  signout: '/api/dsh-imagegen/invite/signout',
} as const

/**
 * External API gateway: owner key management plus OpenAI-compatible model and
 * image routes. The external routes authenticate with a Bearer API key rather
 * than the host browser session.
 */
export const API_GATEWAY_API = {
  keys: '/api/dsh-imagegen/gateway/keys',
  keyCreate: '/api/dsh-imagegen/gateway/keys/create',
  keyRevoke: '/api/dsh-imagegen/gateway/keys/revoke',
  models: '/api/dsh-imagegen/gateway/v1/models',
  images: '/api/dsh-imagegen/gateway/v1/images/generations',
  mcp: '/api/dsh-imagegen/gateway/mcp',
} as const

/** Fine-grained guest capability:
 *  - `read-only`: view the gallery and download single images.
 *  - `generate`: read-only plus create images in the guest portal.
 *  - `manage`: generate plus manage invites/devices from the guest portal. */
export type RemoteInviteScope = 'read-only' | 'generate' | 'manage'

export interface RemoteInviteRecord {
  id: string
  name: string
  scope: RemoteInviteScope
  createdAt: number
  expiresAt: number
  maxUses: number
  uses: number
  /** Per-device UTC-day generation limit; omitted or 0 means unlimited. */
  dailyQuota?: number
  /** Per-device lifetime generation limit; omitted or 0 means unlimited. */
  totalQuota?: number
  /** Allowed portal size keys; omitted or empty means every size. */
  sizes?: string[]
  /** Allowed model aliases; omitted or empty means every portal model. */
  models?: string[]
  revokedAt?: number
}

export interface RemoteDeviceRecord {
  id: string
  inviteId: string
  name: string
  scope: RemoteInviteScope
  createdAt: number
  expiresAt: number
  /** Copied from the invite at redemption time. */
  dailyQuota?: number
  totalQuota?: number
  sizes?: string[]
  models?: string[]
  /** UTC calendar day key (YYYY-MM-DD) of usageCount. */
  usageDay?: string
  usageCount?: number
  /** Lifetime number of reserved generations (includes refunded attempts). */
  usageTotal?: number
  lastSeenAt?: number
  revokedAt?: number
  /** Owner/manager pause; paused devices fail guest authentication until resumed. */
  pausedAt?: number
}

export type RemoteInviteAuditAction =
  | 'invite-created' | 'invite-redeemed' | 'invite-revoked'
  | 'device-revoked' | 'device-denied'
  | 'device-paused' | 'device-resumed' | 'device-updated'

export interface RemoteInviteAuditEvent {
  id: string
  action: RemoteInviteAuditAction
  at: number
  inviteId?: string
  deviceId?: string
  name: string
  /** Device/request label when the event happened, if known. */
  actor?: string
}

export interface RemoteInviteOverview {
  invites: RemoteInviteRecord[]
  devices: RemoteDeviceRecord[]
  /** True only when the profile opts into authenticated trusted-host mode. */
  trustedHost: boolean
  /** Newest-first bounded access audit trail (never contains secrets). */
  audit: RemoteInviteAuditEvent[]
}

export interface RemoteInviteCreateInput {
  name?: string
  scope?: RemoteInviteScope
  ttlHours?: number
  maxUses?: number
  dailyQuota?: number
  totalQuota?: number
  sizes?: string[]
  models?: string[]
}

export interface RemoteInviteCreateResult {
  invite: RemoteInviteRecord
  code: string
  overview: RemoteInviteOverview
}

export interface RemoteInviteRevokeInput {
  inviteId?: string
  deviceId?: string
}

export interface RemoteInviteDeviceUpdateInput {
  deviceId: string
  /** True pauses the device, false resumes it. */
  paused?: boolean
  /** Per-device UTC-day limit override; 0 clears the limit (unlimited). */
  dailyQuota?: number
  /** Per-device lifetime limit override; 0 clears the limit (unlimited). */
  totalQuota?: number
  /** Per-device model allow-list; [] clears the override and inherits the invite. */
  models?: string[]
  /** Per-device size allow-list; [] clears the override and inherits the invite. */
  sizes?: string[]
}

export interface InvitePortalGalleryImage {
  index: number
  url: string
  mime: string
  width?: number
  height?: number
}

export interface InvitePortalGalleryEntry {
  id: string
  createdAt: number
  title: string
  model: string
  size: string
  images: InvitePortalGalleryImage[]
}

export interface InvitePortalSession {
  ok: true
  device: {
    name: string
    scope: RemoteInviteScope
    expiresAt: number
    dailyQuota?: number
    models?: string[]
    /** Remaining generations for the current UTC day; omitted when unlimited. */
    remainingToday?: number
  }
  gallery: InvitePortalGalleryEntry[]
  models: string[]
  /** Allowed models whose resolved channel accepts image-to-image edits. */
  editModels: string[]
  sizes: string[]
  qualities: string[]
}

/** One named API gateway key (the secret is returned only when created). */
export interface GatewayKeyRecord {
  id: string
  name: string
  /** Display-only leading fragment, e.g. `dshimg_abcd1234`. */
  prefix: string
  createdAt: number
  revokedAt?: number
}

export interface GatewayKeyOverview {
  keys: GatewayKeyRecord[]
  /** Whether the profile currently opts into trusted-host remote access. */
  trustedHost: boolean
}

export interface GatewayKeyCreateInput {
  name?: string
}

export interface GatewayKeyCreateResult {
  key: string
  record: GatewayKeyRecord
  overview: GatewayKeyOverview
}

export interface GatewayKeyRevokeInput {
  id?: string
}

/** Official/subscription-backed image providers. */
export const SUBSCRIPTION_PROVIDERS = ['chatgpt-sub', 'grok-sub', 'google-sub', 'openrouter-sub'] as const
export type SubscriptionProvider = typeof SUBSCRIPTION_PROVIDERS[number]

/** Transport protocol a channel uses to reach its gateway. */
export type ChannelProtocol = 'images' | 'chat-completions' | 'gemini' | 'videos'

/** Stored preference: auto keeps old channels on images unless the URL is explicit. */
export type ChannelProtocolPreference = 'auto' | ChannelProtocol

/** Whether an endpoint URL explicitly names an OpenAI-compatible chat route. */
export function isChatCompletionsUrl(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return false
  try {
    return /\/chat\/completions\/?$/.test(new URL(trimmed).pathname)
  } catch {
    return /\/chat\/completions\/?$/.test(trimmed.split(/[?#]/, 1)[0] ?? '')
  }
}

/** Whether an endpoint URL names Google's native Gemini generateContent route
 *  (an exact `:generateContent` URL, or a /v1beta API root). The OpenAI
 *  compatibility layer (`/v1beta/openai/...`) stays on Images or Chat because
 *  it speaks the OpenAI wire protocol, not generateContent. */
export function isGeminiGenerateContentUrl(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return false
  const matchPath = (pathname: string): boolean => {
    const path = pathname.replace(/\/+$/, '')
    if (/:generateContent$/.test(path)) return true
    // Exactly the API root or its model collection; deeper native paths are
    // not channel roots, and /v1beta/openai is the OpenAI-compatible layer.
    return /\/v1beta$/.test(path) || /\/v1beta\/models$/.test(path)
  }
  try {
    return matchPath(new URL(trimmed).pathname)
  } catch {
    return matchPath(trimmed.split(/[?#]/, 1)[0] ?? '')
  }
}

/** Whether an endpoint URL explicitly names an OpenAI-compatible videos route. */
export function isVideosApiUrl(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return false
  const test = (pathname: string): boolean => /\/videos(?:\/generations)?\/?$/i.test(pathname.replace(/\/+$/, ''))
  try {
    return test(new URL(trimmed).pathname)
  } catch {
    return test(trimmed.split(/[?#]/, 1)[0] ?? '')
  }
}

/** Whether a stored value is one of the accepted protocol preferences. */
export function isChannelProtocolPreference(value: unknown): value is ChannelProtocolPreference {
  return value === 'auto' || value === 'images' || value === 'chat-completions' || value === 'gemini' || value === 'videos'
}

/** Both ModelScope inference sites use the same asynchronous Images API. */
export function isModelScopeInference(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    return host === 'api-inference.modelscope.cn' || host === 'api-inference.modelscope.ai'
  } catch {
    return false
  }
}

/** Resolve a channel preference without changing legacy behavior by default. */
export function resolveChannelProtocol(apiUrl: string, preference: ChannelProtocolPreference | undefined = 'auto'): ChannelProtocol {
  if (preference === 'images' || preference === 'chat-completions' || preference === 'gemini' || preference === 'videos') return preference
  if (isChatCompletionsUrl(apiUrl)) return 'chat-completions'
  if (isGeminiGenerateContentUrl(apiUrl)) return 'gemini'
  if (isVideosApiUrl(apiUrl)) return 'videos'
  return 'images'
}

/** Subscription channels with a fixed image model. */
export const DEFAULT_SUBSCRIPTION_MODELS: Record<SubscriptionProvider, string> = {
  'chatgpt-sub': 'gpt-image-2.5-flare',
  'grok-sub': 'grok-imagine-image-2.0',
  'google-sub': 'gemini-3-pro-image',
  'openrouter-sub': 'google/gemini-3-pro-image',
}

/** Human-facing provider names used in status and errors. */
export const SUBSCRIPTION_PROVIDER_DISPLAY_NAMES: Record<SubscriptionProvider, string> = {
  'chatgpt-sub': 'ChatGPT 订阅',
  'grok-sub': 'Grok 订阅',
  'google-sub': 'Google 订阅',
  'openrouter-sub': 'OpenRouter 账号',
}

/** Interfaces that are supported experimentally and should be labelled in the UI. */
export const EXPERIMENTAL_SUBSCRIPTION_PROVIDERS: ReadonlySet<SubscriptionProvider> = new Set(['chatgpt-sub', 'google-sub'])

/** Whether a raw string names one of the subscription providers. */
export function isSubscriptionProvider(value: unknown): value is SubscriptionProvider {
  return typeof value === 'string' && (SUBSCRIPTION_PROVIDERS as readonly string[]).includes(value)
}

/** The image-generation proxy route. */
export const GENERATE_API = '/api/dsh-imagegen/generate'

/** Video-generation studio routes: submit/poll/download upstream on the host. */
export const VIDEO_API = {
  generate: '/api/dsh-imagegen/video/generate',
  list: '/api/dsh-imagegen/video/list',
  file: '/api/dsh-imagegen/video/file',
  remove: '/api/dsh-imagegen/video/remove',
} as const

/** Host-mediated OpenAI-compatible prompt enhancement endpoints. */
export const PROMPT_ENHANCE_API = {
  models: '/api/dsh-imagegen/prompt-enhance/models',
  enhance: '/api/dsh-imagegen/prompt-enhance',
} as const

/** Host-mediated candidate discovery for the configured image API. */
export const IMAGE_MODEL_API = {
  models: '/api/dsh-imagegen/image-models',
} as const

/** Host-served built-in provider catalog (channels the user can instantiate). */
export const PRESETS_API = '/api/dsh-imagegen/presets' as const

/** Loopback-only image reader for Agent tool-result previews. */
export const AGENT_IMAGE_API = '/api/dsh-imagegen/agent-image' as const

/** Store the current composer image for the direct edit_image command. */
export const CONVERSATION_IMAGE_API = '/api/dsh-imagegen/conversation-image' as const

/**
 * Host-computed per-channel usage counters (generation-count badges in the
 * settings card): entries are tallied from the persisted history and gallery
 * by channel + model alias.
 */
export const USAGE_API = '/api/dsh-imagegen/usage' as const

/** Host-computed usage counters (runs and generated images), plus monthly totals. */
export interface UsageCounters {
  byChannel: Record<string, Record<string, number>>
  totals: Record<string, number>
  imagesByChannel: Record<string, Record<string, number>>
  imageTotals: Record<string, number>
  /** Per local month (YYYY-MM): generation runs and generated images by alias. */
  months: Record<string, { totals: Record<string, number>; images: Record<string, number> }>
}

/** Trash (soft-deleted history + gallery entries) route family. */
export const TRASH_API = {
  list: '/api/dsh-imagegen/trash/list',
  restore: '/api/dsh-imagegen/trash/restore',
  purge: '/api/dsh-imagegen/trash/purge',
  empty: '/api/dsh-imagegen/trash/empty',
} as const

export type TrashKind = 'history' | 'gallery'

export interface TrashedEntry {
  kind: TrashKind
  deletedAt: number
  item: HistoryEntry
}

export interface TrashContents {
  entries: TrashedEntry[]
}

/** Host-resident generation queue endpoints. */
export const TASK_API = {
  submit: '/api/dsh-imagegen/tasks/submit',
  list: '/api/dsh-imagegen/tasks/list',
  get: '/api/dsh-imagegen/tasks/get',
  cancel: '/api/dsh-imagegen/tasks/cancel',
  retry: '/api/dsh-imagegen/tasks/retry',
  pause: '/api/dsh-imagegen/tasks/pause',
  resume: '/api/dsh-imagegen/tasks/resume',
  clear: '/api/dsh-imagegen/tasks/clear',
  promote: '/api/dsh-imagegen/tasks/promote',
} as const

/** Reveal the host data directory (saved images) in the OS file manager. */
export const DATA_FOLDER_API = '/api/dsh-imagegen/data-folder/open' as const

/** In-app fallback for phones where no OS file manager launcher exists. */
export const DATA_FOLDER_LIST_API = '/api/dsh-imagegen/data-folder/list' as const
export const DATA_FOLDER_FILE_API = '/api/dsh-imagegen/data-folder/file' as const

export type DataFolderId = 'root' | 'history' | 'gallery'

export interface DataFolderEntry {
  name: string
  path: string
  directory: boolean
  size: number
  modifiedAt: number
}

export interface DataFolderListing {
  path: string
  relativePath: string
  entries: DataFolderEntry[]
  truncated: boolean
}

/**
 * Host-side download saving for phone WebViews, where Blob downloads do not
 * work. Capabilities tell the client whether the engine can write to shared
 * phone storage; save accepts the original file bytes with a `name` query.
 */
export const DOWNLOAD_API = {
  capabilities: '/api/dsh-imagegen/download/capabilities',
  save: '/api/dsh-imagegen/download/save',
  album: '/api/dsh-imagegen/download/album',
} as const

/** Full data backup / migration / restore endpoints. */
export const BACKUP_API = {
  list: '/api/dsh-imagegen/backup/list',
  export: '/api/dsh-imagegen/backup/export',
  restore: '/api/dsh-imagegen/backup/restore',
} as const

export type BackupScope = 'full' | 'meta'
export type BackupSource = 'download' | 'internal'

export interface BackupFileInfo {
  name: string
  source: BackupSource
  bytes: number
  modifiedAt: number
}

export interface BackupExportResult {
  file: BackupFileInfo
  path: string
  bytes: number
  entries: number
  scope: BackupScope
}

export interface BackupRestoreResult {
  restored: number
  skipped: number
  scope: BackupScope
  createdAt: string
  preRestoreBackup?: string
}

/**
 * Generation diagnostics (#38): the retained record of upstream attempts, so a
 * failure can be explained after the fact instead of only being toasted once.
 */
export const DIAGNOSTICS_API = {
  list: '/api/dsh-imagegen/diagnostics/list',
  clear: '/api/dsh-imagegen/diagnostics/clear',
} as const

/**
 * Client-plugin boot report.
 *
 * The client bundle is served by the host and may be cached by the renderer, so
 * "the UI did not change" has two very different causes: a stale bundle, or a
 * registration that never seated. The client posts which build booted and which
 * slots it registered; this route keeps the last report in memory so a support
 * session can tell those apart without a screenshot.
 */
export const CLIENT_BOOT_API = {
  report: '/api/dsh-imagegen/client-boot',
} as const

/** Probe the configured S3-compatible object storage. */
export const STORAGE_API = {
  test: '/api/dsh-imagegen/storage/test',
} as const

/** Read-only import of the legacy shanliuling/dsh-image-gen gallery mirror. */
export const LEGACY_IMPORT_API = '/api/dsh-imagegen/legacy-import' as const

/** Counts shown before the user confirms a legacy import. */
export interface LegacyImportPreview {
  sourceDir: string
  available: boolean
  scanned: number
  candidates: number
  importable: number
  alreadyImported: number
  skippedInvalid: number
  skippedDeleted: number
  attachmentsAvailable: boolean
}

/** Counts returned after a legacy import run. */
export interface LegacyImportResult {
  imported: number
  failed: number
  alreadyImported: number
  skippedInvalid: number
  skippedDeleted: number
  addedToGallery: number
  errors: string[]
}

export const SHARE_API = {
  upload: '/api/dsh-imagegen/share/upload',
  test: '/api/dsh-imagegen/share/test',
} as const

/** Self-hosted image bed: publish images under durable public token URLs. */
export const IMAGE_BED_API = {
  publish: '/api/dsh-imagegen/image-bed/publish',
  list: '/api/dsh-imagegen/image-bed/list',
  revoke: '/api/dsh-imagegen/image-bed/revoke',
  /** Prefix: GET `<image>/<token>` is anonymous and serves the image bytes. */
  image: '/api/dsh-imagegen/image-bed/image',
} as const

/** One published image in the self-hosted image bed. */
export interface ImageBedRecord {
  token: string
  createdAt: number
  mime: string
  size: number
  title?: string
  views: number
}

/** Result of publishing an image to the image bed. */
export interface ImageBedPublishResult {
  record: ImageBedRecord
  /** Absolute URL when the host knows its public base URL, otherwise a path. */
  url: string
}

/** One image-bed entry with its public link. */
export interface ImageBedLink {
  record: ImageBedRecord
  url: string
}

/** Team audit log routes (host-owner only). */
export const AUDIT_API = {
  list: '/api/dsh-imagegen/audit/list',
  clear: '/api/dsh-imagegen/audit/clear',
} as const

/** Who triggered an audited action. */
export type AuditActor = 'local' | 'remote' | 'gateway' | 'guest' | 'agent'

/** One audit log entry (no prompts, secrets or image bytes). */
export interface AuditEvent {
  id: string
  at: number
  actor: AuditActor
  action: string
  detail?: string
}

/** Host-mediated GitHub Release update routes. */
export const UPDATE_API = {
  check: '/api/dsh-imagegen/update/check',
  apply: '/api/dsh-imagegen/update/apply',
} as const

/**
 * Same-origin route family for the host-persisted generation history. Images
 * live as files under ~/.dsh/dsh-imagegen/images/ and are served back through
 * the `image` prefix route, so list responses carry metadata only (never
 * base64) and the browser loads thumbnails/previews lazily.
 */
export const HISTORY_API = {
  list: '/api/dsh-imagegen/history/list',
  append: '/api/dsh-imagegen/history/append',
  remove: '/api/dsh-imagegen/history/remove',
  clear: '/api/dsh-imagegen/history/clear',
  categories: '/api/dsh-imagegen/history/categories',
  assign: '/api/dsh-imagegen/history/assign',
  title: '/api/dsh-imagegen/history/title',
  image: '/api/dsh-imagegen/history/image',
  /** Small JPEG cache for list thumbnails (GET <url>/<file>, POST upload). */
  thumbnail: '/api/dsh-imagegen/history/thumb',
} as const

/**
 * Same-origin route family for the user-curated gallery (favorites). Entries
 * reuse the history wire shape and persist under ~/.dsh/dsh-imagegen/gallery/;
 * unlike history there is no size cap 鈥?the user adds images on purpose.
 */
export const GALLERY_API = {
  list: '/api/dsh-imagegen/gallery/list',
  append: '/api/dsh-imagegen/gallery/append',
  remove: '/api/dsh-imagegen/gallery/remove',
  clear: '/api/dsh-imagegen/gallery/clear',
  tags: '/api/dsh-imagegen/gallery/tags',
  /** Persist OCR text recognized from one gallery image so the gallery search can find it. */
  ocr: '/api/dsh-imagegen/gallery/ocr',
  /** Toggle whether one gallery entry is visible in the invited guest portal. */
  visibility: '/api/dsh-imagegen/gallery/visibility',
  folders: '/api/dsh-imagegen/gallery/folders',
  image: '/api/dsh-imagegen/gallery/image',
  /** Small JPEG cache for gallery card thumbnails. */
  thumbnail: '/api/dsh-imagegen/gallery/thumb',
  /** AI-generated clip-art tags for selected gallery entries. */
  organize: '/api/dsh-imagegen/gallery/ai-organize',
} as const

/** AI image inspection (QA score, issues, OCR text) over the configured vision model. */
export const INSPECT_API = '/api/dsh-imagegen/image/inspect' as const

/** AI privacy-region detection (faces, ID cards, plates, sensitive text) for redaction. */
export const PRIVACY_DETECT_API = '/api/dsh-imagegen/image/privacy-detect' as const

/** In-memory per-channel success/latency stats for the settings health panel. */
export const CHANNEL_HEALTH_API = '/api/dsh-imagegen/channel-health' as const

/** Result of one AI gallery-organizing batch (up to 6 entries). */
export interface GalleryOrganizeResult {
  updated: Array<{ id: string; tags: string[] }>
  failed: Array<{ id: string; message: string }>
}

export const GALLERY_FOLDER_NAME_LIMIT = 80

/** Longest OCR text retained on one gallery entry. */
export const GALLERY_OCR_TEXT_LIMIT = 4000

export interface GalleryFolder {
  id: string
  name: string
}

export interface GalleryContents {
  entries: HistoryEntry[]
  folders: GalleryFolder[]
}

export interface GalleryPlacement {
  /** Null files the image under Unfiled. */
  folderId: string | null
  tags: string[]
}

export type GalleryFolderAction =
  | { action: 'create'; name: string }
  | { action: 'rename'; folderId: string; name: string }
  | { action: 'remove'; folderId: string }
  | { action: 'move'; folderId: string | null; entryIds: string[] }

/** Host-persisted infinite canvas projects and their content-addressed assets. */
export const CANVAS_API = {
  list: '/api/dsh-imagegen/canvas/list',
  create: '/api/dsh-imagegen/canvas/create',
  read: '/api/dsh-imagegen/canvas/read',
  save: '/api/dsh-imagegen/canvas/save',
  remove: '/api/dsh-imagegen/canvas/remove',
  favorite: '/api/dsh-imagegen/canvas/favorite',
  assetUpload: '/api/dsh-imagegen/canvas/asset/upload',
  assetImport: '/api/dsh-imagegen/canvas/asset/import',
  asset: '/api/dsh-imagegen/canvas/asset',
  /** Vision-model layer decomposition for the canvas layer-split tool. */
  layers: '/api/dsh-imagegen/canvas/layers',
  /** Raw-binary upload for arbitrary canvas file nodes (no base64 inflation). */
  fileUpload: '/api/dsh-imagegen/canvas/file/upload',
  /** Structured content preview (text / table / office / archive) of one asset. */
  filePreview: '/api/dsh-imagegen/canvas/file/preview',
  /** Browser-reported active canvas + selection for Agent tools. */
  presence: '/api/dsh-imagegen/canvas/presence',
  /** Active collaborators for one canvas (collaborative editing layer). */
  presenceList: '/api/dsh-imagegen/canvas/presence/list',
} as const

/** Same-origin route family for canvas skills (catalog + run control). */
export const CANVAS_SKILL_API = {
  pptRun: '/api/dsh-imagegen/ppt/run',
  pptTasks: '/api/dsh-imagegen/ppt/tasks',
  pptRuntime: '/api/dsh-imagegen/ppt/runtime',
  list: '/api/dsh-imagegen/canvas/skills/list',
  run: '/api/dsh-imagegen/canvas/skills/run',
  task: '/api/dsh-imagegen/canvas/skills/task',
  cancel: '/api/dsh-imagegen/canvas/skills/cancel',
  /** Local skill library (`~/.dsh/skills`): inspect, install, remove. */
  library: '/api/dsh-imagegen/canvas/skills/library',
  install: '/api/dsh-imagegen/canvas/skills/install',
  remove: '/api/dsh-imagegen/canvas/skills/remove',
  /** Per-skill configuration values declared by `skill.config.json` (or a recipe). */
  configSave: '/api/dsh-imagegen/canvas/skills/config/save',
  /** Run a declaration's `apply` steps (commands / files) with the saved values. */
  configApply: '/api/dsh-imagegen/canvas/skills/config/apply',
} as const

/**
 * Same-origin route family for the prompt-template libraries. The library is
 * multi-source: every request names a source id from {@link TEMPLATE_SOURCES},
 * each source keeps an independent snapshot/image cache host-side, and
 * reference images are proxied through the source-scoped `image` prefix route
 * (`…/image/<sourceId>/<file>`) and cached on disk so repeated views never hit
 * the network again.
 */
export const TEMPLATES_API = {
  list: '/api/dsh-imagegen/templates/list',
  refresh: '/api/dsh-imagegen/templates/refresh',
  sample: '/api/dsh-imagegen/templates/sample',
  image: '/api/dsh-imagegen/templates/image',
} as const

/** Same-origin route family for the user's saved (favorited) templates. */
export const TEMPLATE_FAVORITES_API = {
  list: '/api/dsh-imagegen/templates/favorites/list',
  add: '/api/dsh-imagegen/templates/favorites/add',
  remove: '/api/dsh-imagegen/templates/favorites/remove',
} as const

/** Same-origin route family for saved prompt versions (host-persisted). */
export const PROMPT_HISTORY_API = {
  list: '/api/dsh-imagegen/prompt-versions/list',
  add: '/api/dsh-imagegen/prompt-versions/add',
  remove: '/api/dsh-imagegen/prompt-versions/remove',
  favorite: '/api/dsh-imagegen/prompt-versions/favorite',
  clear: '/api/dsh-imagegen/prompt-versions/clear',
} as const

/** Same-origin route family for reusable generation recipes (host-persisted). */
export const RECIPE_API = {
  list: '/api/dsh-imagegen/recipes/list',
  save: '/api/dsh-imagegen/recipes/save',
  remove: '/api/dsh-imagegen/recipes/remove',
} as const

/** Local data-directory usage report for the storage governance panel. */
export const STORAGE_USAGE_API = '/api/dsh-imagegen/storage/usage' as const

/** Storage governance: audit cleanup candidates and execute safe cleanup actions. */
export const STORAGE_AUDIT_API = '/api/dsh-imagegen/storage/audit' as const
export const STORAGE_CLEAN_API = '/api/dsh-imagegen/storage/clean' as const

/** One reference image bundled into a recipe (data URL, PNG/JPEG/WebP/GIF). */
export interface RecipeReference {
  name: string
  mime: string
  dataUrl: string
}

/** A saved generation recipe: prompt + studio settings + optional references. */
export interface ImageRecipe {
  id: string
  version: 1
  name: string
  prompt: string
  mode: GenerateMode
  model: string
  channelId: string
  size: string
  quality: string
  /** Upstream-native quality preset for models that support one. */
  qualityTier?: string
  n: number
  detail: string
  references: RecipeReference[]
  createdAt: number
  updatedAt: number
}

/** Recipe data accepted when creating or updating a saved recipe. */
export type ImageRecipeInput = Omit<ImageRecipe, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }

/** Portable JSON file shape for exporting/importing one recipe. */
export interface ImageRecipeFile {
  schema: 'dsh-imagegen-recipe'
  version: 1
  name: string
  prompt: string
  mode: GenerateMode
  model: string
  channelId: string
  size: string
  quality: string
  /** Upstream-native quality preset for models that support one. */
  qualityTier?: string
  n: number
  detail: string
  references: RecipeReference[]
}

/** Fixed bucket ids for the local storage usage report. */
export type StorageUsageCategoryId = 'history' | 'gallery' | 'thumbs' | 'canvas' | 'templates' | 'prompts' | 'recipes' | 'other'

/** One category in the local storage usage report. */
export interface StorageUsageCategory {
  id: StorageUsageCategoryId
  bytes: number
  files: number
}

/** Local data-directory disk usage grouped by feature. */
export interface StorageUsage {
  root: string
  totalBytes: number
  totalFiles: number
  categories: StorageUsageCategory[]
  updatedAt: number
}

/** Cleanup actions supported by the storage governance panel. */
export type StorageCleanAction = 'thumbs' | 'orphans' | 'trash'

/** One recycle bin's summary needed to decide an expired-trash cleanup. */
export interface StorageTrashSummary {
  entries: number
  files: number
  bytes: number
  expiredEntries: number
  expiredFiles: number
  expiredBytes: number
  oldestDeletedAt?: number
}

/** Read-only report of reclaimable local data. */
export interface StorageAudit {
  root: string
  generatedAt: number
  expiredDays: number
  trash: {
    history: StorageTrashSummary
    gallery: StorageTrashSummary
  }
  thumbnails: {
    files: number
    bytes: number
  }
  orphans: {
    files: number
    bytes: number
  }
}

/** Result of one storage cleanup operation. */
export interface StorageCleanResult {
  action: StorageCleanAction
  removedFiles: number
  freedBytes: number
  purgedEntries: number
  usage: StorageUsage
}

/** One persisted prompt version. */
export interface PromptVersion {
  id: string
  text: string
  createdAt: number
  lastUsedAt: number
  /** Number of generations that used this exact prompt. */
  uses: number
  model?: string
  mode?: string
  /** Pinned to the top of the list and kept when old versions are trimmed. */
  favorite?: boolean
}

/** Input accepted when a prompt is used or manually saved. */
export interface PromptVersionInput {
  text: string
  model?: string
  mode?: string
}

/** One prompt-template library source (a tab in the library overlay). */
export interface TemplateSourceMeta {
  /** Stable source id: snapshot dir name, image-cache dir, and request key. */
  id: string
  /** Tab label shown in the library overlay. */
  label: string
  /** Source homepage linked in the overlay footer. */
  homepage: string
  /** One-line description of the source (tab tooltip). */
  description: string
  /** False for bundled snapshots that are refreshed with plugin releases. */
  refreshable?: boolean
}

/**
 * The template-library source registry. Each entry is fully independent (own
 * upstream JSON, own image pool, own refresh state) and renders as its own
 * tab; adding a source later means appending an entry here plus a host-side
 * fetch definition in templates-store.ts and an optional bundled snapshot.
 */
export const TEMPLATE_SOURCES: TemplateSourceMeta[] = [
  {
    id: 'vibeui',
    label: '精选案例库',
    homepage: 'https://vibeui.top/',
    description: 'awesome-gpt-image-2 精选提示词案例（vibeui.top 镜像）',
  },
  {
    id: 'canghe',
    label: '沧河案例库',
    homepage: 'https://gpt-image2.canghe.ai/',
    description: 'GPT-Image2 Prompt Gallery（gpt-image2.canghe.ai，定期更新）',
  },
  {
    id: 'handraw',
    label: '手绘模板库',
    homepage: 'https://github.com/yang0/handraw-style',
    description: '手绘风格、排版图型与主题色图鉴（yang0/handraw-style）',
    refreshable: false,
  },
  {
    id: 'prompt-signal',
    label: 'Prompt/Signal',
    homepage: 'https://github.com/andy7076/image_prompt',
    description: 'andy7076/image_prompt 的 570+ 精选生图提示词',
    refreshable: false,
  },
  {
    id: 'evolink',
    label: 'GPT Image 2 案例库',
    homepage: 'https://github.com/EvoLinkAI/awesome-gpt-image-2-prompts',
    description: 'EvoLink 整理的 GPT Image 2 电商、广告、人像、海报、角色与 UI 案例',
    refreshable: false,
  },
]

/** Default source id when a request does not name one (legacy clients). */
export const DEFAULT_TEMPLATE_SOURCE_ID = TEMPLATE_SOURCES[0]!.id

/** True when the id names a registered template source. */
export function isTemplateSourceId(id: string): boolean {
  return TEMPLATE_SOURCES.some(source => source.id === id)
}

/** One prompt-library case as the browser consumes it. */
export interface TemplateCase {
  /** Upstream case id (stable across refreshes; numeric legacy ids are accepted). */
  id: string
  /** Short case title. */
  title: string
  /** Full reusable prompt text. */
  prompt: string
  /** English category name (grouping key). */
  category: string
  /** Chinese category display name. */
  categoryZh: string
  /** Style tags. */
  styles: string[]
  /** Scene tags. */
  scenes: string[]
  /** Original author handle, e.g. @vista8. */
  sourceLabel: string
  /** Original author link. */
  sourceUrl: string
  /** awesome-gpt-image-2 repo anchor link. */
  githubUrl: string
  /** Reference-image key or absolute URL served through the image route ('' when none). */
  image: string
  /** Whether the source gallery featured the case. */
  featured: boolean
}

/** Template-library list payload (one source). */
export interface TemplateListResult {
  /** The source this list belongs to. */
  sourceId: string
  cases: TemplateCase[]
  total: number
  /** Where the served list came from. */
  origin: 'bundled' | 'refreshed'
  /** Upstream repository the library mirrors. */
  repository: string
  /** ISO time of the last successful refresh / bundle snapshot. */
  fetchedAt: string
}

/** Template-library refresh outcome (one source). */
export interface TemplateRefreshResult {
  sourceId: string
  total: number
  fetchedAt: string
}

/** One random inspiration pick served to the studio's empty state. */
export interface TemplateSample {
  /** Source the case came from (drives the image proxy URL). */
  sourceId: string
  /** The sampled case (full prompt is handed to the form on use). */
  case: TemplateCase
}

/** One favorited template as persisted host-side and served to the browser. */
export interface TemplateFavorite {
  /** Stable key: `${sourceId}:${caseId}`. */
  key: string
  /** Source the case came from. */
  sourceId: string
  /** ISO time the favorite was saved. */
  savedAt: string
  /** Full case snapshot, so favorites survive upstream list churn. */
  case: TemplateCase
}

/** Generation modes. */
export type GenerateMode = 'text' | 'edit'

/** Origin information carried by a generation started from the canvas. */
export interface CanvasTaskMeta {
  canvasId: string
  sourceNodeId?: string
  /** Legacy v1 annotation workflow; kept so old history entries still parse. */
  annotationNodeId?: string
  parentNodeId?: string
  placement?: 'right' | 'below'
}

/** One image or file asset referenced by a canvas node. Image assets always
 *  carry real dimensions; file assets may report `0` (nothing to preview). */
export interface CanvasAssetRef {
  assetId: string
  url: string
  mime: string
  bytes: number
  width: number
  height: number
  origin: 'upload' | 'history' | 'gallery' | 'generated'
  originId?: string
  entryId?: string
  imageIndex?: number
  /** Discriminator for nodes that carry arbitrary files; absent = image. */
  kind?: 'image' | 'file'
  /** Original (upload) or produced (skill run) file name, without a path. */
  name?: string
  /** Extracted text head for inline preview of text-like files. */
  textPreview?: string
}

export type CanvasNodeType = 'image' | 'text' | 'file' | 'config'

/** Coarse bucket driving the file node's icon and preview branch. */
export type CanvasFileKind = 'text' | 'pdf' | 'image' | 'office' | 'archive' | 'audio' | 'video' | 'other'

/**
 * One structured file preview built host-side for a canvas file node. Media
 * types that the browser can already render (image / pdf / audio / video) are
 * handed back as an inline URL; everything else arrives decoded, bounded, and
 * shaped for one of the renderers below.
 */
export type CanvasFilePreview =
  /** The asset itself renders in the browser (image, pdf, audio, video). */
  | {
    kind: 'media'
    media: 'image' | 'pdf' | 'audio' | 'video'
    /** Same-origin URL that serves the asset inline. */
    url: string
    width: number
    height: number
  }
  /** Decoded plain text (text files, extracted office documents, PDF fallback). */
  | {
    kind: 'text'
    /** Format bucket used in the UI, e.g. `md` / `docx` / `pdf`. */
    format: string
    text: string
    /** True when the file is longer than the preview cap. */
    truncated: boolean
    /** Total line count of the returned text. */
    lines: number
    /** Non-fatal extraction note (heuristics, partial reads). */
    warning?: string
  }
  /** HTML document rendered in a sandboxed iframe (scripts disabled). */
  | { kind: 'html'; format: 'html'; html: string; truncated: boolean }
  /** Markdown source, rendered to rich text by the client. */
  | { kind: 'markdown'; format: 'markdown'; markdown: string; truncated: boolean }
  /** SVG source, rendered as a browser image (scripts never run in `<img>`). */
  | { kind: 'svg'; format: 'svg'; svg: string; truncated: boolean }
  /** Rectangular data (CSV / TSV / XLSX) rendered as a grid. */
  | {
    kind: 'table'
    format: string
    rows: string[][]
    /** Row count in the source file (may exceed `rows.length`). */
    totalRows: number
    truncated: boolean
  }
  /** ZIP central directory listing. */
  | {
    kind: 'archive'
    entries: Array<{ name: string; size: number; dir: boolean }>
    /** Total entries in the archive (may exceed `entries.length`). */
    totalEntries: number
    truncated: boolean
  }
  /** Structured document preview (DOCX): headings, runs, lists, tables. */
  | { kind: 'document'; format: string; blocks: CanvasDocBlock[]; truncated: boolean }
  /** Slide-deck preview (PPTX): one card per slide with text and pictures. */
  | { kind: 'slides'; format: string; slides: CanvasSlidePreview[]; truncated: boolean }
  /** Nothing readable: the node shows the reason plus a download action. */
  | {
    kind: 'none'
    format: string
    /** Machine-readable reason so the browser can localize its own copy. */
    reason: 'unsupported' | 'unreadable'
    /** Host-side detail; used as a tooltip fallback, never as primary copy. */
    message?: string
  }

/** One styled run of rich document text (bold / italic fragments). */
export interface CanvasDocRun {
  text: string
  bold?: true
  italic?: true
}

/** One block of a structured document preview. Lists arrive pre-grouped so the
 *  renderer only walks a flat sequence. */
export type CanvasDocBlock =
  | { type: 'heading'; level: 1 | 2 | 3; runs: CanvasDocRun[] }
  | { type: 'paragraph'; runs: CanvasDocRun[] }
  | { type: 'list'; ordered: boolean; items: CanvasDocRun[][] }
  | { type: 'table'; rows: string[][] }

/** One slide of a PPTX preview: title, body lines and embedded pictures as
 *  data URLs (bounded: raster formats only, capped count and total bytes). */
export interface CanvasSlidePreview {
  title?: string
  lines: string[]
  images: Array<{ mime: string; data: string }>
}

/** Provenance stamped on nodes produced by a canvas skill run. */
export interface CanvasSkillProvenance {
  id: string
  label: string
  sourceNodeIds: string[]
  createdAt: number
  /** Wall-clock duration of the producing run in ms (absent for instant runs). */
  durationMs?: number
}

/**
 * One skill offered to canvas nodes. `builtin` entries are implemented by this
 * plugin (prompt actions, extraction, PPT conversion); `external` entries come
 * from the host skill registry (`ctx.skills`) and run through their own body.
 */
export interface CanvasSkillDescriptor {
  id: string
  name: string
  description: string
  whenToUse?: string
  origin: 'builtin' | 'external'
  /** light = one chat completion; heavy = a headless DSH agent run. */
  tier: 'light' | 'heavy'
  accepts: CanvasNodeType[]
  output: 'text' | 'image' | 'file' | 'nodes'
  /** Human-readable cost/time hint shown before a heavy run. */
  costHint?: string
  /** Extra preconditions the run reports as actionable errors. */
  requires?: string[]
  /** Built-in parameter vocabulary, e.g. polish styles. */
  params?: Array<{ id: string; label: string; placeholder?: string }>
  /** Host-skill name backing this entry (built-in deck conversion included). */
  skillName?: string
  /** Canonical home of the backing skill, offered as a one-click install. */
  installUrl?: string
  /**
   * Labels of required configuration fields that still have no value. The
   * picker shows them with a "go configure" affordance; it does not disable the
   * action, because a skill may still run without the value.
   */
  configMissing?: string[]
}

export type CanvasSkillTier = CanvasSkillDescriptor['tier']

export type CanvasSkillRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'

/** Node/connection drafts a finished run hands back to the browser. The client
 *  is the single writer: it merges these into the document through its own
 *  mutation path so undo, autosave and revision checks keep working. */
export interface CanvasSkillOutput {
  nodes: CanvasNode[]
  connections: CanvasConnection[]
  warnings: string[]
}

export interface PptTaskProgress {
  lastActivityAt: number
  currentOperation?: string
  upstreamStage?: string
  pages?: Array<{
    page: number
    state: 'pending' | 'running' | 'validated'
    /** Visual objects the reconstruction placed on this page, when it measured them. */
    panels?: number
    bitmaps?: number
    lines?: number
    /** Share of the source page's non-text ink the objects account for (0-100). */
    fidelity?: number
    warnings?: string[]
  }>
  events: Array<{ time: number; label: string; state: 'running' | 'done' | 'warning' }>
}

export interface CanvasSkillTask {
  progress?: PptTaskProgress
  /** Trace identifiers for finding the corresponding host execution log. */
  agentSessionId?: string
  runDirectory?: string
  /** History/checkpoint failure, separate from conversion success or failure. */
  persistenceError?: string
  /** Standalone PPT conversions retain their ordered input thumbnails. */
  pptImages?: CanvasAssetRef[]
  id: string
  canvasId: string
  skillId: string
  label: string
  tier: CanvasSkillTier
  status: CanvasSkillRunStatus
  /** Coarse progress stage for the UI (queued / preparing / running / collecting). */
  stage?: string
  /** Machine-readable phase that drives the run card's step indicator. */
  phase?: 'queued' | 'preparing' | 'running' | 'finalizing' | 'collecting'
  /** Input node ids the run was queued with (the client rebuilds its run cards). */
  nodeIds?: string[]
  startedAt: number
  finishedAt?: number
  /** Copy language of the run, so polled stages stay in the caller's language. */
  language?: string
  output?: CanvasSkillOutput
  error?: string
}

export interface PptRunRequest {
  images: CanvasAssetRef[]
  /** The user chose offline OCR in the conversion form. */
  offlineOcr: boolean
  language?: string
  /** How much of the visual layer to rebuild; empty uses the configured default. */
  visualMode?: 'hybrid' | 'regions' | 'text'
}

export interface PptRuntimeStatus {
  available: boolean
  message: string
}

/** Standalone "reverse-engineer a prompt from images" request (studio + canvas). */
export interface ReversePromptRequest {
  images: CanvasAssetRef[]
  /** Output length: brief / standard / detailed. */
  detail?: 'brief' | 'standard' | 'detailed'
  /** Prompt language: follow the UI, Chinese or English. */
  output?: 'follow' | 'zh' | 'en'
  /** Extra requirement from the user (style focus, keep/change hints). */
  instruction?: string
  language?: string
}

export interface ReversePromptResult {
  prompt: string
}

/** Loopback prompt-reverse endpoint (mirrors the deck's standalone route). */
export const REVERSE_PROMPT_API = {
  run: '/api/dsh-imagegen/reverse-prompt',
} as const

export interface CanvasSkillRunRequest {
  canvasId: string
  skillId: string
  /** Nodes whose content feeds the run (the selected/acting node first). */
  nodeIds: string[]
  /** Free-form instruction (custom polish, extra requirements). */
  instruction?: string
  /** Built-in parameter selection, e.g. `{ style: 'formal' }`. */
  params?: Record<string, string>
  /** New-node placement hint, mirroring the generation workflow. */
  placement?: 'right' | 'below'
  /** UI language for host-rendered copy (pool copy, errors, stage labels). */
  language?: string
  /** Standalone deck runs carry the user's OCR choice to the local pipeline. */
  offlineOcr?: boolean
  /** Per-run override of the visual reconstruction depth. */
  visualMode?: 'hybrid' | 'regions' | 'text'
}

/** Polls and cancels carry the same language hint so stages stay translated.
 *  A `canvasId` without a `taskId` lists that canvas's unfinished runs, which
 *  is how a reopened canvas rebuilds its live run cards. */
export interface CanvasSkillTasksRequest {
  taskId: string
  canvasId?: string
  language?: string
}

export interface CanvasSkillCatalog {
  skills: CanvasSkillDescriptor[]
  /** Whether the host agent runtime is available for heavy skills. */
  agentAvailable: boolean
  /** Whether the host skill registry answered. */
  registryAvailable: boolean
  /**
   * Names of the external skills the canvas can actually offer: whatever the
   * host registry exposes plus everything loadable under the local skill root
   * (`~/.dsh/skills`). Drives the install affordance on entries whose backing
   * skill is missing.
   */
  installed: string[]
  /** Why the catalog is partial, when it is. */
  reason?: string
  /**
   * How the deck conversion will actually execute. `local` means the host
   * process drives the upstream `editppt` CLI itself (no headless agent, no
   * shell permissions, no approval round-trip); `agent` keeps the legacy
   * headless-agent driver. The PPT workspace gates its convert button on
   * `ready`, so a broken agent runtime no longer blocks a working pipeline.
   */
  deckExecution?: {
    mode: 'local' | 'agent'
    ready: boolean
    reason?: string
    /** How much of the visual layer the local pipeline will try to rebuild. */
    visualMode?: 'hybrid' | 'regions' | 'text'
  }
}

/** One configuration field a skill declares (see `docs/skill-config.md`). */
export interface CanvasSkillConfigField {
  id: string
  label: string
  description?: string
  type: 'string' | 'secret' | 'boolean' | 'number' | 'select'
  required?: boolean
  default?: string
  /** `select` only. */
  options?: Array<{ value: string; label: string }>
  /**
   * Whether the value may ride the run prompt as a "configured" context block.
   * Secrets are never exposable, whatever the declaration says.
   */
  expose?: boolean
}

/**
 * One skill's configuration as the panel sees it. Values are never secrets: a
 * secret field reports only whether the host holds one.
 */
export interface CanvasSkillConfigView {
  fields: CanvasSkillConfigField[]
  values: Array<{ id: string; set: boolean; value?: string }>
  /** Where the declaration came from: the skill bundle, or this plugin. */
  source: 'skill' | 'plugin'
  /** Whether `apply` declares steps "save and apply" can run. */
  applicable: boolean
  /** Labels of required fields that still have no value. */
  missing: string[]
  /** Author note rendered above the form. */
  note?: string
  /** Why the declaration was ignored, when it was (host-rendered copy). */
  issue?: string
}

/** Save request: only the fields the user edited are sent. */
export interface CanvasSkillConfigSaveRequest {
  name: string
  /** Edited values; an empty string clears that field. */
  values?: Array<{ id: string; value: string }>
  language?: string
}

export interface CanvasSkillConfigSaveResult {
  ok: boolean
  library: CanvasSkillLibrary
  message?: string
}

/** One executed `apply` step, as reported back to the panel. */
export interface CanvasSkillConfigStep {
  kind: 'command' | 'file'
  /** Human-readable summary of what was executed or written (secrets masked). */
  detail: string
  ok: boolean
  /** Tail of the command output, secrets masked. */
  output?: string
}

export interface CanvasSkillConfigApplyRequest {
  name: string
  language?: string
}

export interface CanvasSkillConfigApplyResult {
  ok: boolean
  library: CanvasSkillLibrary
  steps: CanvasSkillConfigStep[]
  message?: string
}

/** One skill inside the local skill library (`~/.dsh/skills`). */
export interface CanvasSkillLibraryEntry {
  name: string
  description: string
  /** Registry path of the skill's `SKILL.md`, when the registry reports one. */
  path?: string
  sizeBytes: number
  updatedAt: number
  /** Browsable upstream home, when this plugin knows one for the name. */
  installUrl?: string
  /**
   * Why the node skill menu cannot offer this entry, in the caller's language.
   * Present when the host skill registry would ignore the bundle (a
   * non-kebab-case frontmatter name, a missing description, a user-only
   * invocation policy), so an install that "succeeded" is never silently
   * unusable.
   */
  issue?: string
  /** The skill's declared configuration, when it has one. */
  config?: CanvasSkillConfigView
}

export interface CanvasSkillLibrary {
  /** Root the host writes installs into. */
  root: string
  entries: CanvasSkillLibraryEntry[]
  /** Names a source install is available for, so the UI can offer one click. */
  catalog: Array<{ name: string; url: string }>
  /** Whether the host can fetch sources at all (git / network availability). */
  networkAvailable: boolean
}

export interface CanvasSkillInstallRequest {
  /** One or more sources: a git URL, an archive URL, or a raw `SKILL.md` URL. */
  sources?: string[]
  /** Previously uploaded archive asset (from the canvas file upload route). */
  asset?: CanvasAssetRef
  /** Target folder name override for archive installs that carry no name. */
  name?: string
  /** Replace an already installed skill of the same name. */
  force?: boolean
  language?: string
}

export interface CanvasSkillInstallResult {
  ok: boolean
  installed: string[]
  failed: Array<{ source: string; message: string }>
  library: CanvasSkillLibrary
  message?: string
}

export interface CanvasSkillRemoveRequest {
  name: string
  language?: string
}

export interface CanvasSkillRemoveResult {
  ok: boolean
  library: CanvasSkillLibrary
  message?: string
}

/** Normalized (0..1) rectangle inside an image asset: origin top-left. */
export interface CanvasRect {
  x: number
  y: number
  width: number
  height: number
}

/** One annotation box drawn on an image node by the 标注 tool. */
export interface CanvasAnnotation extends CanvasRect {
  id: string
  /** Text node holding the prompt for this box (absent once deleted). */
  nodeId?: string
}

/** Layer kinds produced by the canvas layer-split tool. */
export type CanvasLayerKind = 'background' | 'object' | 'text'

/** One layer in a vision-model decomposition of an image. */
export interface CanvasLayerPlanItem {
  kind: CanvasLayerKind
  label: string
  /** Object/text layers: the normalized box the layer occupies. */
  rect?: CanvasRect
  /** Text layers: the recognized string. */
  text?: string
  /** Text layers: recognized color as a hex string. */
  color?: string
}

/** Result of the host-mediated layer decomposition. */
export interface CanvasLayerPlan {
  layers: CanvasLayerPlanItem[]
}

/** Provenance kept on nodes produced by the layer-split tool. */
export interface CanvasLayerInfo {
  kind: CanvasLayerKind
  label: string
  sourceNodeId: string
}

/** One free-hand stroke on a sketch board. Points are normalized to the board
 *  rect (0..1 on both axes) so the drawing survives resize and raster export. */
export interface CanvasSketchStroke {
  color: string
  /** Stroke width in board pixels (the board's on-screen size at 100% zoom). */
  width: number
  points: Array<{ x: number; y: number }>
}

/** Sketch boards: vector strokes kept in node metadata, rasterized to a PNG
 *  asset in the background so downstream nodes treat the board like an image. */
export interface CanvasSketchDrawing {
  strokes: CanvasSketchStroke[]
}

export interface CanvasViewport {
  x: number
  y: number
  /** Zoom factor. */
  k: number
}

export type { PosterDocument, PosterLayer, PosterTextLayer, PosterImageLayer } from './poster.ts'

/** Free-form per-node state, mirroring the node-graph canvas model. */
export interface CanvasNodeMetadata {
  /** Editable overlay recipe; asset remains the flattened, compatible image. */
  poster?: import('./poster.ts').PosterDocument
  /** Image nodes: the rendered asset. */
  asset?: CanvasAssetRef
  status?: 'idle' | 'generating' | 'success' | 'error'
  error?: string
  /** Config/image nodes: generation settings. */
  prompt?: string
  model?: string
  /** Channel selected alongside the model; omitted means the default channel. */
  channelId?: string
  size?: string
  quality?: string
  /** Upstream-native quality tier for models that expose one. */
  qualityTier?: string
  /** Config nodes: how many images to generate (1-4). */
  count?: number
  /** Config nodes: generation mode (image) or plain writing (text). */
  mode?: 'image' | 'text'
  taskId?: string
  sourceNodeId?: string
  /** Text nodes. */
  text?: string
  fontSize?: number
  /** Text nodes: CSS color for the text (absent = theme label color). */
  color?: string
  /** Text nodes: bold weight toggle. */
  bold?: boolean
  /** Text nodes created by the 标注 tool: the box this prompt describes. */
  annotation?: { sourceNodeId: string; rect: CanvasRect }
  /** Image nodes: annotation boxes drawn on this image. */
  annotations?: CanvasAnnotation[]
  /** Brush mask attached to an input image, used by its next edit generation. */
  editMask?: CanvasAssetRef
  /** Generated nodes: the 标注 edit behind them. The result is composited back
   *  onto the clean original outside these boxes, so the red marker that the
   *  model may echo never reaches the finished image. */
  annotationEdit?: { sourceNodeId: string; boxes: CanvasRect[] }
  /** Native alpha-mask edit; retained so retries keep the same editable region. */
  maskEdit?: { sourceNodeId: string; mask: CanvasAssetRef }
  /** Image nodes: layer-split provenance (label/kind of the extracted layer). */
  layer?: CanvasLayerInfo
  /** Image nodes: the asset carries real transparency (local matting). */
  transparent?: boolean
  /** Sketch boards: the live drawing behind an image node. */
  sketch?: CanvasSketchDrawing
  /** File nodes: coarse bucket driving the icon and preview branch. */
  fileKind?: CanvasFileKind
  /** Skill-produced nodes: which skill produced this and from what. */
  skill?: CanvasSkillProvenance
}

export interface CanvasNode {
  id: string
  type: CanvasNodeType
  title: string
  x: number
  y: number
  width: number
  height: number
  metadata?: CanvasNodeMetadata
}

export interface CanvasConnection {
  id: string
  fromNodeId: string
  toNodeId: string
}

export interface CanvasDocument {
  version: 2
  id: string
  title: string
  revision: number
  viewport: CanvasViewport
  background: 'dots' | 'lines' | 'blank' | 'image' | 'flow' | 'liquid' | 'floatingLines' | 'galaxy' | 'silk' | 'waves' | 'faultyTerminal' | 'dotField' | 'dotGrid' | 'shapeGrid'
  /** Custom background image URL (a canvas asset) when background is 'image'. */
  backgroundImage?: string
  nodes: CanvasNode[]
  connections: CanvasConnection[]
  createdAt: number
  updatedAt: number
}

/** The active canvas mirror the browser reports for Agent tools. */
export interface CanvasPresencePayload {
  document: CanvasDocument
  selectedIds: string[]
  /** Stable per-browser identity for the canvas collaboration layer. */
  clientId?: string
  /** Display name shown to other collaborators; absent means an anonymous guest. */
  name?: string
  /** Hex/CSS color used when highlighting this collaborator's selection. */
  color?: string
}

/** World-space pointer position of a collaborator on the shared canvas. */
export interface CanvasCursor {
  x: number
  y: number
}

/** Lightweight presence heartbeat sent while a canvas is open. */
export interface CanvasPeerPresencePayload {
  clientId: string
  documentId: string
  selectedIds: string[]
  name?: string
  color?: string
  viewport?: CanvasViewport
  /** Latest world-space pointer position; null clears the remote cursor. */
  cursor?: CanvasCursor | null
}

/** One active collaborator seen on a canvas, as reported to other browsers. */
export interface CanvasPresencePeer {
  clientId: string
  name: string
  color: string
  documentId: string
  selectedIds: string[]
  viewport?: CanvasViewport
  cursor?: CanvasCursor
  updatedAt: number
}

export interface CanvasSummary {
  id: string
  title: string
  revision: number
  nodeCount: number
  createdAt: number
  updatedAt: number
  /** User pinned this canvas to the favorites group. */
  favorite?: boolean
}

/** Metadata shared by the ecommerce product-set workflow. */
export interface EcommerceTaskMeta {
  workflow?: 'ecommerce'
  projectId?: string
  projectName?: string
  slotKey?: string
  slotLabel?: string
}

/** Role an uploaded product asset plays in the ecommerce workflow. 'none' is
 *  only used as a slot selection meaning "generate without a reference". */
export type EcommerceRefRole = 'none' | 'product' | 'packaging' | 'detail' | 'style'

/** One planned image slot in a product set. */
export interface ProductSetSlot {
  key: string
  label: string
  description: string
  count: number
  enabled: boolean
  /** Which uploaded asset role this slot uses as its edit reference. */
  refRole?: EcommerceRefRole
}

/** A browser-local ecommerce product-set draft. */
export interface ProductSetDraft {
  projectId: string
  projectName: string
  category: string
  platform: string
  language: string
  /** Custom copy language when language is 'custom'. */
  customLanguage?: string
  size: string
  productName: string
  /** 参数信息（提示词）: the merged reference-info field (v1.5.9+). */
  promptInfo: string
  /** Per-image prompt overrides keyed by `slotKey` (`main-1`, `selling-2`…);
   *  written from the pre-generation preview board. */
  promptOverrides?: Record<string, string>
  /** Legacy v1.5.9 separate fields; folded into promptInfo on load. */
  sellingPoints?: string
  protectedFeatures?: string
  styleHint?: string
  slots: ProductSetSlot[]
}

/** A client → host generate request (what the panel collects). */
export interface GenerateRequest extends EcommerceTaskMeta, IterationMeta {
  /** Text-to-image or image-to-image; channel configuration controls the endpoint. */
  mode: GenerateMode
  /**
   * Let the host pick a connected channel/model that satisfies this request.
   * The resolved task/record carries the concrete `model` and `channelId`
   * instead, so retries and history stay deterministic.
   */
  autoRoute?: boolean
  /** Folder the new history task lands in; omitted for the uncategorized list. */
  categoryId?: string
  /**
   * User-facing model name (an alias from the channel's model catalog). The
   * host maps it onto the configured channel and fills `upstream` with the
   * real id before the engine sees it.
   */
  model: string
  /** The prompt. Upstream providers may impose their own length limits. */
  prompt: string
  /** Canvas size as an aspect ratio: 'auto' or e.g. '1:1' / '16:9' / '21:9'.
   *  The host maps it onto each model's own vocabulary (aspect_ratio for Grok
   *  and Nano Banana, resolution-tier size for Seedream, clarity-aware pixel
   *  sizes for GPT Image 2+, and legacy presets for other OpenAI endpoints). */
  size: string
  /** Clarity tier: 'auto' | '1k' | '2k' | '4k'. The host maps it onto the
   *  model's own vocabulary (resolution for Grok, image_size for Nano Banana,
   *  size for Seedream, size + quality for GPT Image 2+, and quality for
   *  other OpenAI-compatible models). */
  quality: string
  /**
   * Upstream-native quality preset (e.g. gpt-image-2.6-sunburst:
   * auto | low | medium | high | xhigh | max). Separate from `quality`,
   * which still selects the clarity/output-size target.
   */
  qualityTier?: string
  /** Number of images, 1-4. */
  n: number
  /**
   * Passthrough detail parameter: '' (omit), 'standard', or 'high'. Some
   * gpt-image-2 gateways expose it; official OpenAI endpoints reject unknown
   * parameters, so the UI defaults to '' (omit).
   */
  detail: string
  /** Explicit fields from a host-side Agent tool call; these win over matching channel overrides. */
  toolOverrides?: Array<'size' | 'quality' | 'qualityTier' | 'detail'>
  /** Reference image as a data URL (edit mode only). */
  image?: string
  /** PNG alpha mask matching the first reference; transparent pixels are editable. */
  mask?: string
  /** Additional reference images as data URLs (edit mode only). The first
   *  image stays in `image`; providers that accept several references get them
   *  all, and narrower adapters reject requests with too many references. */
  images?: string[]
  /** Original reference-image name, retained in the history entry. */
  refName?: string
  /** Channel this request targets (the host falls back to the default when
   *  absent, and re-routes by model alias when the alias lives elsewhere). */
  channelId?: string
  /** Channel display name snapshot, kept on the history entry (host-filled). */
  channel?: string
  /** Upstream model id actually sent to the gateway (host-filled from the
   *  alias mapping; defaults to `model` when absent). */
  upstream?: string
  /** Stable client-created id shared by the tasks in one comparison run. */
  comparisonId?: string
  /** All model aliases selected for one comparison run. */
  comparisonModels?: string[]
  /** Optional canvas lineage metadata. */
  canvas?: CanvasTaskMeta
  /** Bypass the generation cache for this request (history reruns want fresh output). */
  noCache?: boolean
}

/** One generated image, normalized host-side to base64 so the browser never
 *  has to fetch the upstream (no CORS, no key exposure). */
export interface GeneratedImage {
  historyId?: string
  historyImageIndex?: number
  /** Decoded file dimensions, never inferred from the requested quality tier. */
  width?: number
  height?: number
  model?: string
  channelId?: string
  channel?: string
  upstream?: string
  /** Raw base64 payload (no data: prefix). */
  b64: string
  /** MIME type of the payload, e.g. image/png. */
  mime: string
  /** Upstream revised prompt, when provided. */
  revisedPrompt?: string
  /** Producing generation's elapsed time, excluding queue wait and history writes. */
  durationMs?: number
  /** True when the result was reused from an earlier identical generation. */
  cached?: boolean
  /** History entry whose image bytes were reused for this result. */
  cachedFrom?: string
}

/** Client -> host video generation request (one clip per call). */
export interface VideoGenerateRequest {
  model: string
  prompt: string
  /** Upstream video model id resolved from the channel catalog (host-filled). */
  upstream?: string
  channelId?: string
  channel?: string
  /** Aspect ratio ('16:9') or explicit resolution ('1280x720'); optional. */
  size?: string
  /** Duration in seconds; model-supported values vary (e.g. 4/8/12). */
  seconds?: string
  /** Optional single reference image as a data URL (image-to-video). */
  referenceImage?: string
}

/** One generated video, normalized host-side to base64. */
export interface GeneratedVideo {
  b64: string
  mime: string
  width?: number
  height?: number
  durationSeconds?: number
  revisedPrompt?: string
}

/** Successful video generation outcome. */
export interface VideoGenerateResult {
  video: GeneratedVideo
  model: string
  channelId?: string
  channel?: string
  upstream?: string
  /** Server-side task id when the gateway exposed one. */
  remoteId?: string
}

/** One saved video entry served by the video studio routes. */
export interface VideoEntry {
  id: string
  createdAt: number
  prompt: string
  model: string
  size?: string
  seconds?: string
  channelId?: string
  channel?: string
  mime: string
  /** Same-origin URL to the stored video file. */
  url: string
  durationMs?: number
  width?: number
  height?: number
  durationSeconds?: number
}

/** What the client submits to persist a generated video. */
export interface VideoEntryInput {
  prompt: string
  model: string
  size?: string
  seconds?: string
  channelId?: string
  channel?: string
  mime: string
  b64: string
  durationMs?: number
  width?: number
  height?: number
  durationSeconds?: number
}

/** Successful generate outcome. */
export interface GenerateResult {
  images: GeneratedImage[]
  /** Updated host-persisted history, when returned by the generate route. */
  history?: HistoryEntry[]
  /** Persistence failure after images were successfully generated. */
  historyError?: string
  /** Set when some of the parallel requests behind one task failed but at
   *  least one succeeded: the surviving images are kept (compacted in order)
   *  and this message names what happened to the rest. */
  partialError?: string
}

/**
 * One model mapping in a channel's catalog: the display alias the user, the
 * panel, and the Agent see, and the upstream model id actually sent to the
 * gateway. The alias defaults to the upstream id but can be renamed freely.
 */
export interface ModelMapping {
  /** User-facing model name (defaults to the upstream id). */
  alias: string
  /** Upstream model id sent to the gateway. */
  id: string
}

/**
 * One configured image channel (provider). Secrets never live here — the API
 * key is stored at `channelSecrets.<channelId>` in the settings document so
 * whole-array writes can never clobber keys the user did not re-enter.
 */
export interface ChannelConfig {
  /** Stable channel id (the channelSecrets dict is keyed by it). */
  id: string
  /** Preset provider id this channel was created from ('' = custom). */
  preset: string
  /** Display name shown in the list, the panel, and Agent guidance. */
  name: string
  /** OpenAI-compatible base URL, or the exact generation URL when apiUrlFull is true. */
  apiUrl: string
  /** Use apiUrl verbatim instead of appending /images/generations or /images/edits. */
  apiUrlFull: boolean
  /** Send one image-to-image reference as JSON to /images/generations (#117). */
  editViaGenerations?: boolean
  /**
   * Watermark preference for image models advertising supportsWatermarkToggle.
   * Absent means the provider default (on for Seedream and SenseNova).
   */
  watermark?: boolean
  /** SenseNova prompt expansion; absent means the provider default (on). */
  promptExtend?: boolean
  /** Additional fields for this channel's OpenAI-compatible Images requests. */
  extraBody?: import('./image-extra-body.ts').ImageExtraBody
  /** Request protocol; 'auto' infers chat-completions / Gemini from the URL shape. */
  protocol?: ChannelProtocolPreference
  /** Authentication source; absent means the legacy API-key path. */
  auth?: 'api-key' | 'subscription'
  /** Subscription provider when auth is subscription. */
  subscription?: SubscriptionProvider
  /** The channel's model catalog (alias → upstream id). */
  models: ModelMapping[]
}

/** One built-in provider as the settings card consumes it. */
export interface PresetProviderView {
  id: string
  name: string
  apiUrl: string
  hint: string
  models: ModelMapping[]
  /** Set for subscription-backed presets. */
  subscription?: SubscriptionProvider
  /** True when the subscription relies on an undocumented interface. */
  experimental?: boolean
  /** Default wire protocol for channels instantiated from this preset. */
  protocol?: ChannelProtocolPreference
}

export type GenerationTaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'

export interface GenerationTask extends EcommerceTaskMeta {
  id: string
  request: GenerateRequest
  status: GenerationTaskStatus
  createdAt: number
  startedAt?: number
  finishedAt?: number
  result?: GenerateResult
  error?: string
}

/**
 * Wire shape for the queue poll. Reference-image and result payloads stay
 * host-side; the client hydrates a completed task once through TASK_API.get.
 */
export interface GenerationTaskSummary extends Omit<GenerationTask, 'result'> {
  resultAvailable: boolean
}

/** Host queue state returned by the task poll feed. */
export interface GenerationQueueState {
  tasks: GenerationTaskSummary[]
  paused: boolean
  concurrency: number
}

/** What one upstream attempt was doing (see diagnostics-store.ts). */
export type DiagnosticPhase = 'generate' | 'fetch-result' | 'poll-task' | 'chat' | 'config'

/**
 * One retained upstream attempt (#38). Every string is already redacted
 * host-side, so the panel may render and copy these freely.
 */
export interface DiagnosticEntry {
  id: string
  at: number
  phase: DiagnosticPhase
  channel: string
  model: string
  mode: string
  /** The exact URL called, query string stripped. */
  url: string
  method: string
  status?: number
  errorCode?: string
  failureCode?: string
  message: string
  bodyExcerpt?: string
  requestExcerpt?: string
  requestBytes?: number
  responseBytes?: number
  durationMs: number
  hadAuth: boolean
  apiUrlFull?: boolean
}
/** GitHub Release update information shown by the client. */
export interface UpdateInfo {
  currentVersion: string
  latestVersion: string
  updateAvailable: boolean
  releaseUrl: string
  publishedAt?: string
  /** Markdown release body shown in the update popover. */
  releaseNotes?: string
  /** How the current launcher allows this plugin to be updated. */
  installMode?: 'cli' | 'host' | 'host-managed'
  profile?: string
}

/** One history image reference as the browser consumes it (a served URL). */
export interface HistoryImageRef {
  historyId?: string
  historyImageIndex?: number
  width?: number
  height?: number
  model?: string
  channelId?: string
  channel?: string
  upstream?: string
  /** Same-origin URL: `${HISTORY_API.image}/<file>`. */
  url: string
  /** Cached small JPEG thumbnail: `${HISTORY_API.thumbnail}/<file>.jpg`. */
  thumbUrl?: string
  /** MIME type, e.g. image/png. */
  mime: string
  /** Upstream revised prompt, when provided. */
  revisedPrompt?: string
  /** Producing generation's elapsed time; absent on older records and uploads. */
  durationMs?: number
  /** True when this result was reused from an earlier identical generation. */
  cached?: boolean
  /** History entry whose image bytes were reused for this result. */
  cachedFrom?: string
}

/** A saved generation as the browser consumes it (metadata + served images). */
/** Optional provenance; old records remain valid. */
export interface IterationMeta {
  parentId?: string
  parentImageIndex?: number
  threadId?: string
}

/** One user-created folder in image history. */
export interface HistoryCategory {
  id: string
  name: string
  createdAt: number
  /** Parent category for a nested folder; absent means top level. */
  parentId?: string
}

/** Maximum zero-based nesting depth for a history category. */
export const HISTORY_CATEGORY_MAX_DEPTH = 3

export interface HistoryEntry extends EcommerceTaskMeta, IterationMeta {
  refs?: HistoryImageRef[]
  id: string
  createdAt: number
  mode: GenerateMode
  model: string
  prompt: string
  /** User-edited display title; absent means the prompt is the title. */
  title?: string
  size: string
  quality: string
  /** Upstream-native quality preset when the model supports one. */
  qualityTier?: string
  detail: string
  n: number
  images: HistoryImageRef[]
  /** Original reference-image names (edit mode), retained for display. */
  refName?: string
  /** User-managed gallery labels (unused by history entries). */
  tags?: string[]
  /** Text recognized from the image by AI inspection (OCR), searchable in the gallery. */
  ocrText?: string
  /** Gallery folder membership. Older and unfiled assets have no folder id. */
  folderId?: string
  /** Whether invited guest devices may see this gallery entry. Absent means visible. */
  guestVisible?: boolean
  /** Channel id snapshot (usage counters key by it for new entries). */
  channelId?: string
  /** Channel display name snapshot (survives channel deletion). */
  channel?: string
  /** Stable id shared by the history entries in one comparison run. */
  comparisonId?: string
  /** Model aliases included in the comparison run. */
  comparisonModels?: string[]
  /** User-created history category; absent means uncategorized. */
  categoryId?: string
  canvas?: CanvasTaskMeta
}

/** A history entry the client submits for persistence (images still carry base64). */
export interface HistoryEntryInput extends EcommerceTaskMeta, IterationMeta {
  refs?: GeneratedImage[]
  categoryId?: string
  /** Whether invited guest devices may see this gallery entry. Absent means visible. */
  guestVisible?: boolean
  id: string
  createdAt: number
  mode: GenerateMode
  model: string
  prompt: string
  size: string
  quality: string
  /** Upstream-native quality preset when the model supports one. */
  qualityTier?: string
  detail: string
  n: number
  images: GeneratedImage[]
  refName?: string
  /** Text recognized from the image by AI inspection (OCR), searchable in the gallery. */
  ocrText?: string
  /** Channel id snapshot, tallied by the usage endpoint. */
  channelId?: string
  /** Channel display name snapshot (survives channel deletion). */
  channel?: string
  /** Stable id shared by the history entries in one comparison run. */
  comparisonId?: string
  /** Model aliases included in the comparison run. */
  comparisonModels?: string[]
  canvas?: CanvasTaskMeta
  /** Generation cache key (host-filled; never trusted from the client). */
  cacheKey?: string
}
