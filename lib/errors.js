/** An expected failure: shown to the user as a message, without a stack trace. */
export class CliError extends Error {
  constructor(message, { detail = '', exitCode = 1 } = {}) {
    super(message)
    this.detail = detail
    this.exitCode = exitCode
  }
}
