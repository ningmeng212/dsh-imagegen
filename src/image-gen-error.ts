/** A generation failure with a user-presentable message. */
export class ImageGenError extends Error {
  /** Stable wire code. */
  readonly code: string
  /** HTTP status when the failure came from a response; drives retry decisions. */
  readonly status?: number

  constructor(message: string, code = 'generate-failed', status?: number) {
    super(message)
    this.name = 'ImageGenError'
    this.code = code
    this.status = status
  }
}
