import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const tempDir = () => mkdtempSync(join(tmpdir(), 'clip-test-'));

export function makeVideo(file: string, options: { size?: string; seconds?: number; hue?: number; audio?: boolean; codec?: string; tags?: string[] } = {}): void {
  const { size = '360x640', seconds = 2, hue = 0, audio = true, codec = 'libx264', tags = [] } = options;
  execFileSync(process.env.FFMPEG_PATH ?? 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${size}:r=30:d=${seconds},hue=h=${hue}`,
    ...(audio ? ['-f', 'lavfi', '-i', `sine=f=${300 + hue}:d=${seconds}`, '-c:a', 'aac'] : []),
    '-c:v', codec, '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', ...tags.flatMap((t) => ['-metadata', t]), '-movflags', '+use_metadata_tags', file,
  ]);
}
