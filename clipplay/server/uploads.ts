import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, truncate } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { UserError } from './errors.ts';

const ID = /^u-[0-9a-f]{24}-\d{1,13}$/;
export const CHUNK_BYTES = 16 * 1024 * 1024;

/**
 * 조각 업로드. 받은 양은 파일 크기가 말해 주고 전체 크기는 id에 들어 있어서
 * 전화가 오거나 서버가 다시 떠도 이어서 올릴 수 있다.
 */
export class Uploads {
  private readonly dir: string;
  private readonly maxBytes: number;
  private readonly busy = new Set<string>();

  constructor(dir: string, maxBytes: number) {
    this.dir = dir;
    this.maxBytes = maxBytes;
  }

  private path(id: string): string {
    if (!ID.test(id)) throw new UserError('업로드를 찾을 수 없습니다.', 404);
    return join(this.dir, id);
  }
  private total = (id: string) => Number(id.split('-')[2]);

  async create(size: unknown): Promise<{ id: string; chunk: number }> {
    if (typeof size !== 'number' || !Number.isInteger(size) || size < 1) throw new UserError('파일 크기가 잘못됐습니다.');
    if (size > this.maxBytes) throw new UserError(`영상은 ${Math.floor(this.maxBytes / 1024 ** 2)}MB까지 올릴 수 있습니다.`, 413);
    await mkdir(this.dir, { recursive: true });
    const id = `u-${randomBytes(12).toString('hex')}-${size}`;
    await pipeline(Readable.from([]), createWriteStream(join(this.dir, id)));
    return { id, chunk: CHUNK_BYTES };
  }

  async received(id: string): Promise<number> {
    const info = await stat(this.path(id)).catch(() => null);
    if (!info) throw new UserError('업로드를 찾을 수 없습니다.', 404);
    return info.size;
  }

  async write(id: string, offset: number, body: ReadableStream<Uint8Array> | null): Promise<number> {
    const path = this.path(id);
    if (this.busy.has(id)) throw new UserError('같은 파일을 이미 받고 있습니다.', 409);
    this.busy.add(id);
    try {
      const have = await this.received(id);
      if (!Number.isInteger(offset) || offset < 0 || offset > have) throw new UserError('올릴 위치가 맞지 않습니다.', 409);
      if (!body) throw new UserError('내용이 비었습니다.');
      await truncate(path, offset);
      let left = Math.min(CHUNK_BYTES, this.total(id) - offset);
      const guard = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          left -= chunk.length;
          done(left < 0 ? new UserError('조각이 너무 큽니다.', 413) : null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(body as NodeReadableStream), guard, createWriteStream(path, { flags: 'a' }));
      return await this.received(id);
    } finally {
      this.busy.delete(id);
    }
  }

  /** 다 받은 파일을 원본 폴더로 옮긴다. */
  async take(id: string, target: string, check: (path: string) => Promise<void>): Promise<void> {
    const path = this.path(id);
    if ((await this.received(id)) !== this.total(id)) throw new UserError('아직 다 올라오지 않았습니다.', 409);
    await check(path);
    await rename(path, target);
  }

  async sweep(maxAgeMs = 2 * 24 * 3_600_000): Promise<void> {
    for (const name of await readdir(this.dir).catch(() => [])) {
      const info = await stat(join(this.dir, name)).catch(() => null);
      if (ID.test(name) && info && Date.now() - info.mtimeMs > maxAgeMs) await rm(join(this.dir, name), { force: true });
    }
  }
}
