/** 사용자에게 그대로 보여 줘도 되는 오류. 502·504는 Cloudflare가 본문을 자체 오류 페이지로 바꾸므로 쓰지 않는다. */
export class UserError extends Error {
  readonly status: 400 | 404 | 409 | 422 | 429 | 503 | 507;
  constructor(message: string, status: UserError['status'] = 400) {
    super(message);
    this.status = status;
  }
}
