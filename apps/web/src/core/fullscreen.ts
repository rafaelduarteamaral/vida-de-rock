import { lockLandscape } from './touch';

export const isFullscreen = (): boolean => document.fullscreenElement !== null;

export function toggleFullscreen(): void {
  if (isFullscreen()) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().then(lockLandscape).catch(() => undefined);
}
