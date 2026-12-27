/**
 * Prompt variable matrices: `{变量名}` placeholders plus per-variable value
 * lists expand into one prompt per cartesian combination. Pure helpers keep
 * parsing, de-duplication and ordering testable without the DOM.
 */

export const MAX_PROMPT_MATRIX_OUTPUTS = 32

const VARIABLE_PATTERN = /\{([\p{L}\p{N}_-]{1,40})\}/gu

/** Unique placeholder names in first-appearance order. */
export function extractPromptVariables(prompt: string): string[] {
  const seen = new Set<string>()
  const names: string[] = []
  for (const match of prompt.matchAll(VARIABLE_PATTERN)) {
    const name = match[1]!
    if (seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return names
}

/** Split a value textarea on commas, Chinese punctuation or newlines. */
export function parseVariableValues(text: string): string[] {
  const seen = new Set<string>()
  const values: string[] = []
  for (const raw of text.split(/[\n,，;；、]+/)) {
    const value = raw.trim()
    if (value === '' || seen.has(value)) continue
    seen.add(value)
    values.push(value)
  }
  return values
}

/** Count combinations without building them, for live previews. */
export function promptMatrixCount(values: Readonly<Record<string, readonly string[]>>, variables: readonly string[]): number {
  if (variables.length === 0) return 1
  let total = 1
  for (const name of variables) {
    const list = values[name] ?? []
    if (list.length === 0) return 0
    total *= list.length
    if (!Number.isSafeInteger(total)) return Number.MAX_SAFE_INTEGER
  }
  return total
}

/**
 * Expand the prompt into concrete prompts. Missing values for a referenced
 * variable yield an empty list; a prompt without placeholders yields itself.
 */
export function buildPromptMatrix(prompt: string, values: Readonly<Record<string, readonly string[]>>): string[] {
  const variables = extractPromptVariables(prompt)
  if (variables.length === 0) return [prompt]
  const lists = variables.map(name => values[name] ?? [])
  if (lists.some(list => list.length === 0)) return []
  const outputs: string[] = []
  const walk = (index: number, assignment: Record<string, string>): void => {
    if (index === variables.length) {
      outputs.push(prompt.replace(VARIABLE_PATTERN, (whole, name: string) =>
        Object.prototype.hasOwnProperty.call(assignment, name) ? assignment[name]! : whole))
      return
    }
    const name = variables[index]!
    for (const value of lists[index]!) {
      assignment[name] = value
      walk(index + 1, assignment)
    }
  }
  walk(0, {})
  return outputs
}
