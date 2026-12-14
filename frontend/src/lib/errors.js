export class SearchError extends Error {
  constructor(message, { status = 0, retryable = false, timedOut = false } = {}) {
    super(message);
    this.name = 'SearchError';
    this.status = status;
    this.retryable = retryable;
    this.timedOut = timedOut;
  }
}
