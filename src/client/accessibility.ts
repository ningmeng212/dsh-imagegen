/**
 * 本地无障碍与显示偏好。
 *
 * 偏好只保存在当前浏览器的 localStorage 中，通过 <html data-dsh-imagegen-a11y>
 * 上的令牌驱动样式（见 panel.module.css 末尾的全局规则），不通过宿主同步、
 * 不上传任何内容。读取/写入失败（隐私模式、存储被禁用）时静默回退到默认值。
 */

/** localStorage 键名。 */
export const ACCESSIBILITY_STORAGE_KEY = 'dsh-imagegen:accessibility'

/** 驱动样式的根属性名。 */
export const ACCESSIBILITY_ATTR = 'data-dsh-imagegen-a11y'

/** 偏好结构。 */
export interface AccessibilityPreferences {
  /** 减少动画：关闭过渡与动画。 */
  reducedMotion: boolean
  /** 大字号：放大生图面板与设置中的文字/控件。 */
  largeText: boolean
  /** 高对比度：加强弱化文字、边框与键盘焦点轮廓。 */
  highContrast: boolean
}

export const DEFAULT_ACCESSIBILITY_PREFERENCES: Readonly<AccessibilityPreferences> = Object.freeze({
  reducedMotion: false,
  largeText: false,
  highContrast: false,
})

/** 偏好到根属性令牌的映射。 */
const TOKEN_KEYS: Readonly<Record<keyof AccessibilityPreferences, string>> = Object.freeze({
  reducedMotion: 'reduced-motion',
  largeText: 'large-text',
  highContrast: 'high-contrast',
})

type RootLike = Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

/** 解析 localStorage 中的 JSON；无效或旧格式一律回退默认值。 */
export function parseAccessibilityPreferences(raw: string | null): AccessibilityPreferences {
  if (!raw) return { ...DEFAULT_ACCESSIBILITY_PREFERENCES }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_ACCESSIBILITY_PREFERENCES }
    }
    const record = parsed as Record<string, unknown>
    return {
      reducedMotion: record.reducedMotion === true,
      largeText: record.largeText === true,
      highContrast: record.highContrast === true,
    }
  } catch {
    return { ...DEFAULT_ACCESSIBILITY_PREFERENCES }
  }
}

/** 把偏好序列化成要写入 localStorage 的字符串。 */
export function serializeAccessibilityPreferences(preferences: AccessibilityPreferences): string {
  return JSON.stringify({
    reducedMotion: preferences.reducedMotion === true,
    largeText: preferences.largeText === true,
    highContrast: preferences.highContrast === true,
  })
}

function defaultStorage(): StorageLike | undefined {
  try {
    return (globalThis as { localStorage?: StorageLike }).localStorage
  } catch {
    return undefined
  }
}

/** 从 localStorage 读取偏好，全部失败时返回默认值。 */
export function loadAccessibilityPreferences(storage: StorageLike | undefined = defaultStorage()): AccessibilityPreferences {
  if (storage === undefined) return { ...DEFAULT_ACCESSIBILITY_PREFERENCES }
  try {
    return parseAccessibilityPreferences(storage.getItem(ACCESSIBILITY_STORAGE_KEY))
  } catch {
    return { ...DEFAULT_ACCESSIBILITY_PREFERENCES }
  }
}

/** 保存偏好到 localStorage，存储不可用时静默忽略。 */
export function saveAccessibilityPreferences(
  preferences: AccessibilityPreferences,
  storage: StorageLike | undefined = defaultStorage(),
): void {
  if (storage === undefined) return
  try {
    storage.setItem(ACCESSIBILITY_STORAGE_KEY, serializeAccessibilityPreferences(preferences))
  } catch {
    // 存储被禁用或配额已满：偏好只在本次页面生效。
  }
}

/** 把偏好转成根属性上的令牌列表（空格分隔）。 */
export function accessibilityTokens(preferences: AccessibilityPreferences): string[] {
  const tokens: string[] = []
  for (const [key, token] of Object.entries(TOKEN_KEYS)) {
    if (preferences[key as keyof AccessibilityPreferences] === true) tokens.push(token)
  }
  return tokens
}

/** 把偏好应用到根元素；没有任何开启项时移除属性。 */
export function applyAccessibilityPreferences(
  preferences: AccessibilityPreferences,
  root: RootLike | undefined = typeof document === 'undefined' ? undefined : document.documentElement,
): void {
  if (root === undefined) return
  const tokens = accessibilityTokens(preferences)
  if (tokens.length === 0) {
    root.removeAttribute(ACCESSIBILITY_ATTR)
    return
  }
  root.setAttribute(ACCESSIBILITY_ATTR, tokens.join(' '))
}

/** 启动时读取并应用已保存的偏好；返回应用后的偏好。 */
export function initializeAccessibilityPreferences(
  storage: StorageLike | undefined = defaultStorage(),
  root: RootLike | undefined = typeof document === 'undefined' ? undefined : document.documentElement,
): AccessibilityPreferences {
  const preferences = loadAccessibilityPreferences(storage)
  applyAccessibilityPreferences(preferences, root)
  return preferences
}
