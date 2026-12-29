/* The kinds of damage and their colours, the same in every view. */
export const DAMAGE_KINDS = ['physical', 'magic', 'true'] as const;

/** Static class names, so Tailwind finds them in the source. */
export const DAMAGE_BG = { physical: 'bg-dmg-physical', magic: 'bg-dmg-magic', true: 'bg-dmg-true' } as const;
export const DAMAGE_TEXT = {
  physical: 'text-dmg-physical',
  magic: 'text-dmg-magic',
  true: 'text-dmg-true',
} as const;
