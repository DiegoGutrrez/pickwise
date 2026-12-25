/**
 * Composition root (architecture.md section 3): creates the adapters, passes them to the services and
 * starts the app. No logic of its own.
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, ipcMain, Menu, screen, session, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { ImportService } from '../core/application/actions/import-service';
import { AppService } from '../core/application/app-service';
import { DataService } from '../core/application/data/data-service';
import { PersonalService } from '../core/application/personal/personal-service';
import { systemClock as clock } from '../infrastructure/electron/clock';
import { listDisplays, moveToDisplay } from '../infrastructure/electron/displays';
import { createIpcStatePublisher, registerIntentBridge } from '../infrastructure/electron/ipc';
import { createElectronLogger } from '../infrastructure/electron/logger';
import { createAppUpdater } from '../infrastructure/electron/updater';
import { createMainWindow, hardenSession, type MainWindow } from '../infrastructure/electron/window';
import { createLiveGame } from '../infrastructure/live';
import { createLeagueClientAdapters } from '../infrastructure/lcu';
import { createBlitzSource } from '../infrastructure/sources/blitz';
import { createSourceHttp, userAgent } from '../infrastructure/sources/common/http';
import { createLolalyticsSource, slugResolverFromStaticData } from '../infrastructure/sources/lolalytics';
import { createOpggSource } from '../infrastructure/sources/opgg';
import { createSqliteRepositories, DATABASE_FILE_NAME, openDatabase } from '../infrastructure/sqlite';
import { createAssetRequestHandler, createStaticData } from '../infrastructure/static';
import { handleAssetProtocol, registerAssetScheme } from '../infrastructure/static/electron';
import { EXTERNAL_LINKS } from '../shared/contract';

const isDev = !app.isPackaged;
const APP_ID = 'io.github.diegogutrrez.pickwise';

// Must run before the app is ready: the renderer loads icons from pickwise-asset:// (M4).
registerAssetScheme();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  start();
}

function start(): void {
  let mainWindow: MainWindow | null = null;

  app.on('second-instance', () => {
    const window = mainWindow?.window;
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  // The `appId` of electron-builder.yml, which the installer gives its shortcuts: with the same id the
  // running window and a pinned shortcut are one taskbar button, with the app's icon.
  if (!isDev) app.setAppUserModelId(APP_ID);
  // Closing the window quits the app (ui-window.md); a tray icon can come later.
  app.on('window-all-closed', () => app.quit());
  // No menu: it would bring Electron's own zoom shortcuts, and the interface size owns those (D-056).
  Menu.setApplicationMenu(null);

  void app.whenReady().then(async () => {
    const appVersion = app.getVersion();
    const userData = app.getPath('userData');
    const logger = createElectronLogger({ level: isDev ? 'debug' : 'info' });
    logger.info('app', 'starting', { version: appVersion });
    hardenSession(session.defaultSession);

    let databaseFile = DATABASE_FILE_NAME;
    const database = openDatabase(join(userData, databaseFile));
    const repos = createSqliteRepositories(database, { clock, logger });
    const settings = await repos.settings.get();

    const staticData = createStaticData({ cacheDir: join(userData, 'static'), appVersion, logger });
    handleAssetProtocol(session.defaultSession, createAssetRequestHandler(staticData.assets, logger));
    void staticData.warmUp();

    const league = createLeagueClientAdapters({
      logger,
      clock,
      lockfilePath: settings.client.lockfilePath,
    });
    const sources = [
      createBlitzSource({ logger, appVersion, clock }),
      createLolalyticsSource({
        http: createSourceHttp({ source: 'lolalytics', appVersion, logger }),
        clock,
        logger,
        championSlug: slugResolverFromStaticData(staticData),
      }),
      createOpggSource({ appVersion, logger, champions: () => staticData.champions('en_US'), clock }),
    ];

    const updater = createAppUpdater({ autoUpdater, userAgent: userAgent(appVersion), logger });
    const publisher = createIpcStatePublisher(() => mainWindow?.window.webContents ?? null);
    const service = new AppService({
      client: league.client,
      live: createLiveGame({ logger, champions: () => staticData.champions('en_US') }),
      data: new DataService({
        sources,
        cache: repos.datasetCache,
        health: repos.sourceHealth,
        settings: repos.settings,
        clock,
        logger,
      }),
      personal: new PersonalService({
        profile: league.profile,
        history: league.history,
        games: repos.games,
        ranks: repos.ranks,
        clock,
        logger,
      }),
      importer: new ImportService({
        runePages: league.runePages,
        summonerSpells: league.summonerSpells,
        logger,
      }),
      staticData,
      capabilities: Object.fromEntries(sources.map((source) => [source.id, source.capabilities])),
      settings: repos.settings,
      lists: repos.championLists,
      notes: repos.notes,
      health: repos.sourceHealth,
      publisher,
      updater,
      shell: {
        openExternal: (link) => shell.openExternal(EXTERNAL_LINKS[link]),
        displays: () => listDisplays(mainWindow?.window ?? null),
        moveToDisplay: (displayId) => {
          if (mainWindow) moveToDisplay(mainWindow.window, displayId);
        },
        applyInterfaceSize: (size) => mainWindow?.applyInterfaceSize(size),
      },
      clock,
      logger,
      appVersion,
    });

    const rendererUrl = isDev ? (process.env['ELECTRON_RENDERER_URL'] ?? null) : null;
    const rendererDir = join(__dirname, '../renderer');
    const rendererDirUrl = pathToFileURL(rendererDir).href;
    const unregisterIntents = registerIntentBridge({
      ipcMain,
      handler: service,
      currentState: () => publisher.current(),
      isTrustedSender: (url) => (rendererUrl ? url.startsWith(rendererUrl) : url.startsWith(rendererDirUrl)),
      logger,
    });

    app.once('will-quit', () => {
      unregisterIntents();
      service.stop();
      updater.stop();
      league.stop();
      database.close();
    });

    await service.start(); // follows the client from here on, so nothing the client says is missed
    league.start();
    if (app.isPackaged) updater.start();

    const windowChanged = (): void => void service.windowChanged();
    mainWindow = await createMainWindow({
      preloadPath: join(__dirname, '../preload/index.js'),
      rendererUrl,
      rendererFile: join(rendererDir, 'index.html'),
      settings: repos.settings,
      logger,
      appVersion,
      devTools: isDev,
      ...(isDev ? { iconFile: join(app.getAppPath(), 'build/icon.ico') } : {}),
      onInterfaceSizeChanged: windowChanged,
    });
    mainWindow.window.on('moved', windowChanged);
    screen.on('display-added', windowChanged);
    screen.on('display-removed', windowChanged);
    windowChanged();
  });
}
