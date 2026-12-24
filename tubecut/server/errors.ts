/** 사용자에게 그대로 보여 줘도 되는 오류. */
export class UserError extends Error {
  readonly status: 400 | 404 | 409 | 422 | 429 | 502 | 507;
  constructor(message: string, status: UserError['status'] = 400) {
    super(message);
    this.status = status;
  }
}
