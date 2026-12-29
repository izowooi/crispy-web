import type { Boot } from '../shared/boot.ts';
import type { Clip } from '../shared/types.ts';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
/** </script>나 <!--가 들어간 제목이 데이터 블록을 끝내지 못하게 한다. */
export const inlineJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');

export function renderPage(template: string, boot: Boot, baseUrl: string, clip?: Clip): string {
  const first = clip ?? boot.clips.find((c) => c.rev > 0);
  const title = clip ? `${clip.emoji} ${clip.title}` : 'ClipPlay';
  const description = clip ? clip.description || '가족 영상' : '우리 가족의 순간을 넘겨 보세요';
  const image = clip ? `${baseUrl}/m/${clip.id}/poster.jpg?v=${clip.rev}` : `${baseUrl}/og-image.png`;
  const head = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<meta property="og:type" content="${clip ? 'video.other' : 'website'}" />`,
    `<meta property="og:site_name" content="ClipPlay" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta property="og:url" content="${escapeHtml(baseUrl + (clip ? `/c/${clip.id}` : '/'))}" />`,
    ...(first ? [`<link rel="preload" as="image" href="/m/${first.id}/poster.jpg?v=${first.rev}" fetchpriority="high" />`] : []),
    `<script type="application/json" id="boot">${inlineJson(boot)}</script>`,
  ].join('\n    ');
  return template.replace('<!--head-->', () => head);
}
