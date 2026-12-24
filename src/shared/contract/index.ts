/**
 * The IPC contract between main and the renderer (architecture.md section 3, M12). The only code the
 * renderer shares with the rest of the app. It imports nothing but zod.
 */
export * from './bridge';
export * from './channels';
export * from './idle';
export * from './in-game';
export * from './intents';
export * from './schemas';
export * from './state';
export * from './static-bundle';
export * from './view-models';
