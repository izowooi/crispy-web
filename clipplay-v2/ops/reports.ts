import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DATE = /^\d{4}-\d\d-\d\d$/;

export interface ReportMeta { date: string; hasReport: boolean; hasPatch: boolean }

export function listReports(dir: string): ReportMeta[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => DATE.test(name)).sort().reverse().slice(0, 60).map((date) => ({
    date, hasReport: existsSync(join(dir, date, 'report.md')), hasPatch: existsSync(join(dir, date, 'patch.diff')),
  }));
}

export function readReport(dir: string, date: string): { date: string; report: string; patch: string } | null {
  if (!DATE.test(date) || !existsSync(join(dir, date))) return null;
  const read = (name: string) => (existsSync(join(dir, date, name)) ? readFileSync(join(dir, date, name), 'utf8').slice(0, 200_000) : '');
  return { date, report: read('report.md'), patch: read('patch.diff') };
}
