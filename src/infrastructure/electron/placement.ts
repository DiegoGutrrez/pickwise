import type { Rect, WindowPlacement } from '../../core/domain/types';

/** The parts of Electron's `Display` the placement needs, so this stays testable without Electron. */
export interface DisplayLike {
  id: number;
  workArea: Rect;
}

export interface PlacementPlan {
  displayId: number;
  bounds: Rect;
  maximized: boolean;
}

export const MIN_WINDOW_SIZE = { width: 960, height: 600 } as const;

/**
 * Where the window opens (architecture.md M12, ui-window.md): the last display and bounds when that display
 * still exists; otherwise, on first start, the first non-primary display maximized; and the primary display
 * as the fallback.
 */
export function planPlacement(
  displays: DisplayLike[],
  primaryId: number,
  saved: WindowPlacement | null,
): PlacementPlan {
  const primary = displays.find((d) => d.id === primaryId) ?? displays[0];
  if (!primary) throw new Error('No display available');

  if (saved) {
    const display = displays.find((d) => d.id === saved.displayId);
    if (display) {
      return {
        displayId: display.id,
        bounds: fitInto(saved.bounds, display.workArea),
        maximized: saved.maximized,
      };
    }
    // The saved display is gone: the primary one, maximized.
    return { displayId: primary.id, bounds: centred(primary.workArea), maximized: true };
  }

  const secondary = displays.find((d) => d.id !== primary.id);
  const target = secondary ?? primary;
  return { displayId: target.id, bounds: centred(target.workArea), maximized: true };
}

/** Keeps saved bounds inside the display's work area, never below the minimum size. */
export function fitInto(bounds: Rect, area: Rect): Rect {
  const width = clamp(bounds.width, Math.min(MIN_WINDOW_SIZE.width, area.width), area.width);
  const height = clamp(bounds.height, Math.min(MIN_WINDOW_SIZE.height, area.height), area.height);
  const x = clamp(bounds.x, area.x, area.x + area.width - width);
  const y = clamp(bounds.y, area.y, area.y + area.height - height);
  return { x, y, width, height };
}

/** A window of 80% of the work area, centred: the size it restores to when un-maximized. */
function centred(area: Rect): Rect {
  const width = Math.max(Math.min(MIN_WINDOW_SIZE.width, area.width), Math.round(area.width * 0.8));
  const height = Math.max(Math.min(MIN_WINDOW_SIZE.height, area.height), Math.round(area.height * 0.8));
  return centredOn(area, { width, height });
}

export function centredOn(area: Rect, { width, height }: { width: number; height: number }): Rect {
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
