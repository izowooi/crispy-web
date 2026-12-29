import type { DeviceClass } from '../../shared/tuning.ts';

export interface DeviceEnv {
  os: string; osVer: string; browser: string; model: string;
  mem: number; cores: number; dpr: number; vw: number; vh: number; conn: string; saveData: boolean; standalone: boolean;
}
interface NavigatorExtras {
  deviceMemory?: number;
  standalone?: boolean;
  connection?: { effectiveType?: string; saveData?: boolean };
  userAgentData?: { getHighEntropyValues(keys: string[]): Promise<{ model?: string; platformVersion?: string }> };
}
const nav = navigator as Navigator & NavigatorExtras;

export function parseUa(ua: string, touchPoints: number): { os: string; osVer: string; browser: string } {
  const pick = (re: RegExp) => ua.match(re)?.[1] ?? '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
  const os = ios ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : 'other';
  // Safari 26부터 UA의 OS 버전이 18로 고정되어 Version/이 더 정확하다.
  const osVer = ios ? pick(/Version\/(\d+(?:\.\d+)?)/) || pick(/OS (\d+(?:_\d+)?)/).replace('_', '.') : pick(/Android (\d+)/);
  const browser =
    /KAKAOTALK/i.test(ua) ? 'KakaoTalk' : /SamsungBrowser\/(\d+)/.test(ua) ? `Samsung ${pick(/SamsungBrowser\/(\d+)/)}`
    : /(?:CriOS|Chrome)\/(\d+)/.test(ua) ? `Chrome ${pick(/(?:CriOS|Chrome)\/(\d+)/)}`
    : /(?:FxiOS|Firefox)\/(\d+)/.test(ua) ? `Firefox ${pick(/(?:FxiOS|Firefox)\/(\d+)/)}` : /Safari/.test(ua) ? 'Safari' : 'other';
  return { os, osVer, browser };
}

export function classify(os: string, osVer: string, mem: number, cores: number): DeviceClass {
  if (os === 'iOS') return osVer && Number.parseFloat(osVer) < 16 ? 'ios-old' : 'ios';
  if (os === 'Android') return (mem > 0 && mem <= 2) || (cores > 0 && cores <= 4) ? 'android-low' : 'android';
  return 'desktop';
}

const ua = parseUa(navigator.userAgent, navigator.maxTouchPoints ?? 0);
export const klass = classify(ua.os, ua.osVer, nav.deviceMemory ?? 0, navigator.hardwareConcurrency ?? 0);
export const isStandalone = () => nav.standalone === true || matchMedia('(display-mode: standalone)').matches;
export const isIos = ua.os === 'iOS';
export const inKakao = ua.browser === 'KakaoTalk';

/** 데이터 절약 모드이거나 회선이 느리면 낮은 화질로 시작한다. */
export const slowNetwork = () => nav.connection?.saveData === true || /^(slow-2g|2g|3g)$/.test(nav.connection?.effectiveType ?? '');

export async function readEnv(): Promise<DeviceEnv> {
  // Chrome·삼성 인터넷은 UA에서 기종을 숨기므로 따로 묻는다.
  const hints = await nav.userAgentData?.getHighEntropyValues(['model', 'platformVersion']).catch(() => undefined);
  return {
    ...ua, osVer: hints?.platformVersion?.split('.')[0] || ua.osVer, model: hints?.model ?? '',
    mem: nav.deviceMemory ?? 0, cores: navigator.hardwareConcurrency ?? 0, dpr: devicePixelRatio, vw: innerWidth, vh: innerHeight,
    conn: nav.connection?.effectiveType ?? '', saveData: nav.connection?.saveData === true, standalone: isStandalone(),
  };
}
