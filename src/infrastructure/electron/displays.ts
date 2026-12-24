import { screen, type BrowserWindow } from 'electron';
import type { DisplayView } from '../../shared/contract';
import { planPlacement } from './placement';

/** The connected monitors, for the picker in the settings (D-094). */
export function listDisplays(window: BrowserWindow | null): DisplayView[] {
  const primary = screen.getPrimaryDisplay().id;
  const current = window && !window.isDestroyed() ? screen.getDisplayMatching(window.getBounds()).id : null;
  return screen.getAllDisplays().map((display) => ({
    id: display.id,
    label: display.label,
    width: display.size.width,
    height: display.size.height,
    primary: display.id === primary,
    current: display.id === current,
  }));
}

/** Moves the window to a monitor, maximized if it was; the window saves its new placement on its own. */
export function moveToDisplay(window: BrowserWindow, displayId: number): void {
  const display = screen.getAllDisplays().find((entry) => entry.id === displayId);
  if (!display) throw new Error('That monitor is not connected');
  const maximized = window.isMaximized();
  if (maximized) window.unmaximize();
  // Alone in the list, the monitor is the one the plan falls back to.
  window.setBounds(planPlacement([display], display.id, null).bounds);
  if (maximized) window.maximize();
}
