import type { ContentfulStatusCode } from 'hono/utils/http-status';

export class UserError extends Error {
  readonly status: ContentfulStatusCode;
  constructor(message: string, status: ContentfulStatusCode = 400) {
    super(message);
    this.status = status;
  }
}
