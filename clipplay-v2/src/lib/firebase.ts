import { klass } from './device.ts';
import { build, connectSink } from './telemetry.ts';

type Trace = (name: string, durationMs: number, attributes: Record<string, string>, metrics: Record<string, number>) => void;
let trace: Trace | null = null;
/** Performance Monitoring에 재생 시작 시간을 남긴다. 아직 불러오지 않았으면 버린다(자체 통계에는 남는다). */
export const recordTrace: Trace = (...args) => trace?.(...args);

/** 첫 영상이 나온 뒤에 불러 첫 화면을 늦추지 않는다. 광고 차단기가 막아도 앱은 그대로 돈다. */
export async function startFirebase(config: Record<string, string>): Promise<void> {
  const [{ initializeApp }, crash, perf] = await Promise.all([
    import('firebase/app'), import('firebase/crashlytics'), import('firebase/performance'),
  ]);
  const app = initializeApp(config);
  const crashlytics = crash.getCrashlytics(app, { appVersion: build, customAttributes: { device_class: klass } });
  connectSink((error, data) => crash.recordError(crashlytics, error, data));
  const performanceApi = perf.getPerformance(app);
  trace = (name, durationMs, attributes, metrics) => {
    perf.trace(performanceApi, name).record(Date.now() - durationMs, Math.max(1, Math.round(durationMs)), { attributes, metrics });
  };
}
