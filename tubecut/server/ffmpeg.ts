import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { config } from './config.ts';

export async function supportsRequestSize(): Promise<boolean> {
  const { stdout } = await promisify(execFile)(config.ffmpeg, ['-hide_banner', '-h', 'protocol=http']);
  return stdout.includes('-request_size');
}

const STALL_MS = 120_000;

/** ffmpeg를 실행하고 처리한 초를 알려 준다. 2분간 진행이 없으면 끊는다. */
export function runFfmpeg(args: string[], signal: AbortSignal, onSeconds: (seconds: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(config.ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL' });
    // 같은 장비의 다른 서비스를 밀어내지 않는다.
    if (child.pid) try { os.setPriority(child.pid, 10); } catch { /* 이미 끝났다 */ }

    let stderr = '';
    let last = -1;
    const stall = setTimeout(() => {
      stderr += '\nstalled';
      child.kill('SIGKILL');
    }, STALL_MS);

    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      for (const [, us] of chunk.matchAll(/out_time_us=(\d+)/g)) {
        const seconds = Number(us) / 1e6;
        if (seconds > last) {
          last = seconds;
          stall.refresh();
          onSeconds(seconds);
        }
      }
      // faststart 재배치 중에는 out_time이 멈춘다.
      if (chunk.includes('progress=end')) stall.refresh();
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-4000); });
    child.on('error', (error) => { clearTimeout(stall); reject(error); });
    child.on('close', (code) => {
      clearTimeout(stall);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg ${code}: ${stderr.trim()}`));
    });
  });
}
