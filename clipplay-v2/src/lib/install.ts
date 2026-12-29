import { useSyncExternalStore } from 'react';
import { track } from './telemetry.ts';

interface InstallEvent extends Event { prompt(): Promise<{ outcome: string }> }
let saved: InstallEvent | null = null;
const listeners = new Set<() => void>();
const update = (event: InstallEvent | null) => { saved = event; listeners.forEach((run) => run()); };

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); update(e as InstallEvent); });
window.addEventListener('appinstalled', () => { update(null); track('ui', { action: 'installed' }); });

export const useInstallable = () => useSyncExternalStore((run) => { listeners.add(run); return () => listeners.delete(run); }, () => saved !== null);
export async function promptInstall(): Promise<void> {
  const event = saved;
  update(null);
  await event?.prompt();
}
