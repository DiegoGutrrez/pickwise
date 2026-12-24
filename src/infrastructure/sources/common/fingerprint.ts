import { createHash } from 'node:crypto';

/**
 * Structural fingerprint of a JSON response (D-022): the set of paths and value types, ignoring the values
 * themselves and the length of arrays. Two responses with the same shape have the same fingerprint, so a
 * change of format shows up as a new fingerprint.
 *
 * - Object keys are kept, sorted. Keys that look like IDs (only digits) are collapsed into `#`, because
 *   sources key records by champion ID and the set of champions changes with the data, not the format.
 * - Array elements are merged into one `[]` path.
 */
export function structuralShape(value: unknown): string[] {
  const paths = new Set<string>();
  walk(value, '$', paths);
  return [...paths].sort();
}

export function structuralFingerprint(value: unknown): string {
  return createHash('sha256').update(structuralShape(value).join('\n')).digest('hex').slice(0, 16);
}

const MAX_DEPTH = 24;

function walk(value: unknown, path: string, paths: Set<string>, depth = 0): void {
  const type = typeOf(value);
  paths.add(`${path}:${type}`);
  if (depth >= MAX_DEPTH) return;
  if (type === 'array') {
    for (const element of value as unknown[]) walk(element, `${path}[]`, paths, depth + 1);
  } else if (type === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      walk(child, `${path}.${/^\d+$/.test(key) ? '#' : key}`, paths, depth + 1);
    }
  }
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}
