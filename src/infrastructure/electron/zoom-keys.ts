/** The parts of Electron's `Input` the shortcut needs. */
export interface KeyInputLike {
  type: string;
  key: string;
  code: string;
  control: boolean;
  meta: boolean;
  alt: boolean;
}

/**
 * Ctrl + / Ctrl − / Ctrl 0 change the interface size from any view (D-056). Both the main keyboard and
 * the numeric keypad work; Ctrl Shift = (which gives "+") counts as Ctrl +.
 */
export function zoomStepForInput(input: KeyInputLike): 'in' | 'out' | 'reset' | null {
  if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return null;
  if (input.key === '+' || input.key === '=' || input.code === 'NumpadAdd') return 'in';
  if (input.key === '-' || input.key === '_' || input.code === 'NumpadSubtract') return 'out';
  if (input.key === '0' || input.code === 'Numpad0' || input.code === 'Digit0') return 'reset';
  return null;
}
