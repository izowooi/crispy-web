/** 편집 암호를 정한다. 평문은 저장하지 않는다. 사용: npm run set-password (암호를 물어본다) */
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { hashPassword } from '../server/auth.ts';

const file = join(import.meta.dirname, '..', '.env');
const rl = createInterface({ input: process.stdin, terminal: false });
if (process.stdin.isTTY) process.stdout.write('새 편집 암호(8자 이상): ');
const { value: password = '' } = await rl[Symbol.asyncIterator]().next() as { value?: string };
rl.close();
if (password.length < 8) throw new Error('8자 이상으로 정해 주세요.');

const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter((l) => l && !l.startsWith('CLIP_PASSWORD_HASH=')) : [];
if (!lines.some((l) => l.startsWith('CLIP_SESSION_SECRET='))) lines.push(`CLIP_SESSION_SECRET=${randomBytes(32).toString('hex')}`);
lines.push(`CLIP_PASSWORD_HASH=${hashPassword(password)}`);
writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
chmodSync(file, 0o600);
console.log('저장했습니다. 서버를 다시 시작하면 적용되고 기존 로그인은 풀립니다.');
