/** Stable error codes thrown by `detectDialect` for unusable input. */
export type CsvDialectErrorCode = 'ERR_INVALID_INPUT' | 'ERR_EMPTY_INPUT' | 'ERR_TOO_SHORT';

/**
 * Structured error thrown by `detectDialect` when the caller input is not a
 * usable string sample. Content problems in a valid sample never throw this;
 * they are reported through the returned result.
 */
export class CsvDialectError extends Error {
  /** Stable machine-readable code for the unusable input. */
  readonly code: CsvDialectErrorCode;

  /**
   * @param code Stable error code.
   * @param message Plain English explanation; not a stable contract.
   */
  constructor(code: CsvDialectErrorCode, message: string) {
    super(message);
    this.name = 'CsvDialectError';
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
