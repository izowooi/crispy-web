import type { DeviceClass } from './tuning.ts';

export const EVENT_TYPES = [
  'session', 'ftue', 'view', 'error', 'video_error', 'autoplay_blocked', 'downgrade', 'suspected_crash', 'vital', 'ui',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export type EventData = Record<string, string | number | boolean>;

export interface TelemetryEvent { type: EventType; at: number; clipId?: string; data: EventData }
export interface TelemetryBatch { session: string; device: string; klass: DeviceClass; build: string; events: TelemetryEvent[] }
