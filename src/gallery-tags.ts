/**
 * Turning the vision model's free-form answer into bounded gallery tags.
 *
 * Models ignore strict "comma separated" instructions now and then: they
 * answer with numbered lists, bullet points, hashtags or a short sentence.
 * Normalizing here keeps the gallery index tidy and caps how many tags one
 * AI pass may add.
 */

export const MAX_MODEL_TAGS = 8
export const MAX_MODEL_TAG_LENGTH = 24

const TAG_SPLIT = /[,，、;；|\n\r]+/
const BULLET_PREFIX = /^\s*(?:[-*•●▪]|\d+[.)、])\s*/
const WRAPPERS = /^[\s"'`“”‘’「」『』()（）\[\]【】]+|[\s"'`“”‘’「」『』()（）\[\]【】]+$/g

/** Split a model answer into at most `limit` unique, trimmed tags. */
export function parseModelTags(input: string, limit = MAX_MODEL_TAGS): string[] {
  const seen = new Set<string>()
  const tags: string[] = []
  for (const raw of input.split(TAG_SPLIT)) {
    let tag = raw.replace(BULLET_PREFIX, '').replace(WRAPPERS, '').trim()
    tag = tag.replace(/^#+/, '').replace(/[.。!！?？]+$/, '').trim()
    if (tag === '') continue
    if (tag.length > MAX_MODEL_TAG_LENGTH) tag = tag.slice(0, MAX_MODEL_TAG_LENGTH).trimEnd()
    const key = tag.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
    if (tags.length >= Math.max(1, limit)) break
  }
  return tags
}

/** Merge existing tags with newly suggested ones without duplicates. */
export function mergeGalleryTags(existing: readonly string[], incoming: readonly string[], limit = 20): string[] {
  const seen = new Set<string>()
  const merged: string[] = []
  for (const raw of [...existing, ...incoming]) {
    const tag = raw.trim()
    if (tag === '') continue
    const key = tag.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(tag)
    if (merged.length >= limit) break
  }
  return merged
}
