import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** A Data Dragon version such as "16.24.1". */
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
/** Locales and file names go into paths: only plain names get in. */
const SAFE_SEGMENT = /^[A-Za-z0-9_.-]+$/;

export interface DiskCache {
  /** The raw JSON of a cached file, or undefined when it is not there or not readable. */
  readJson(version: string, locale: string, name: string): Promise<unknown>;
  writeJson(version: string, locale: string, name: string, data: unknown): Promise<void>;
  readIcon(version: string, kind: string, id: number): Promise<Uint8Array | undefined>;
  writeIcon(version: string, kind: string, id: number, data: Uint8Array): Promise<void>;
  /** The versions with something cached, newest first. */
  versions(): Promise<string[]>;
}

/**
 * The cache under `%APPDATA%/Pickwise/static/` (architecture.md M4): `<version>/<locale>/<file>.json` and
 * `<version>/icons/<kind>/<id>.png`. Files are written to a temporary name and renamed, so a crash never
 * leaves a half-written file that would later be read as valid.
 */
export function createDiskCache(root: string): DiskCache {
  async function write(path: string, data: string | Uint8Array): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, data);
    await rename(temporary, path);
  }

  async function read(path: string): Promise<Buffer | undefined> {
    try {
      return await readFile(path);
    } catch {
      return undefined;
    }
  }

  const jsonPath = (version: string, locale: string, name: string): string =>
    join(root, safe(version), safe(locale), ...name.split('/').map(safe)) + '.json';
  const iconPath = (version: string, kind: string, id: number): string =>
    join(root, safe(version), 'icons', safe(kind), `${Math.trunc(id)}.img`);

  return {
    async readJson(version, locale, name) {
      const bytes = await read(jsonPath(version, locale, name));
      if (!bytes) return undefined;
      try {
        return JSON.parse(bytes.toString('utf8')) as unknown;
      } catch {
        return undefined; // corrupt: treated as missing and fetched again
      }
    },
    writeJson: (version, locale, name, data) => write(jsonPath(version, locale, name), JSON.stringify(data)),
    async readIcon(version, kind, id) {
      const bytes = await read(iconPath(version, kind, id));
      return bytes && bytes.length > 0 ? new Uint8Array(bytes) : undefined;
    },
    writeIcon: (version, kind, id, data) => write(iconPath(version, kind, id), data),
    async versions() {
      let entries: string[];
      try {
        entries = await readdir(root);
      } catch {
        return [];
      }
      return entries
        .filter((entry) => VERSION_PATTERN.test(entry))
        .sort(compareVersions)
        .reverse();
    },
  };
}

function safe(segment: string): string {
  if (!SAFE_SEGMENT.test(segment) || segment === '.' || segment === '..') {
    throw new Error(`Unsafe cache path segment: ${segment}`);
  }
  return segment;
}

/** Orders "16.9.1" before "16.24.1": numeric, part by part. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
