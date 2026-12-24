import { protocol, type Session } from 'electron';
import { ASSET_SCHEME } from './assets';

/**
 * Declares `pickwise-asset://` as a standard, secure scheme the renderer may load images from. Electron
 * requires this before the app is ready.
 */
export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/** Serves `pickwise-asset://` on a session. Call after the app is ready. */
export function handleAssetProtocol(
  session: Session,
  handler: (request: Request) => Promise<Response>,
): void {
  session.protocol.handle(ASSET_SCHEME, handler);
}
