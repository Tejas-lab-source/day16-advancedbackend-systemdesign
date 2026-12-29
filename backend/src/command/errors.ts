/** A business rule said no. The API turns this into HTTP 409 (or 404), not a 500. */
export class RuleError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 409) {
    super(message);
    this.statusCode = statusCode;
  }
}
