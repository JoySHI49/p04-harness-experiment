import { app, BrowserWindow, ipcMain } from 'electron';
import * as path from 'path';
import { registerIpcHandlers } from './ipc-handlers';
import { DocumentService } from '../services/document-service';
import { QaService } from '../services/qa-service';
import { IndexingService } from '../services/indexing-service';
import { PersistenceService } from '../services/persistence-service';
import { logger, serializeError } from '../services/logger';

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // The preload script requires ../shared/types; sandboxed preloads
      // cannot require project modules, which silently breaks the IPC bridge.
      sandbox: false,
    },
    title: 'Knowledge Base',
  });

  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    logger.error('renderer.preload_error', {
      preloadPath,
      ...serializeError(error),
    });
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    // Forward renderer warnings/errors into the main log file
    if (level >= 2) {
      logger.error('renderer.console', { message, line, sourceId });
    }
  });

  // In development, load from Vite dev server or built renderer
  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  logger.info('window.created', { isDev });
}

function initializeServices() {
  const dataDir = path.join(app.getPath('userData'), 'knowledge-base-data');
  logger.init(path.join(dataDir, 'logs'));
  logger.info('app.starting', {
    version: app.getVersion(),
    dataDir,
    logFile: logger.getLogFile(),
    platform: process.platform,
  });

  try {
    const persistence = new PersistenceService(dataDir);
    const documentService = new DocumentService(persistence);
    const indexingService = new IndexingService(persistence);
    const qaService = new QaService(persistence);
    logger.info('services.initialized');

    registerIpcHandlers(ipcMain, {
      documentService,
      indexingService,
      qaService,
    });
  } catch (err) {
    logger.error('services.init_failed', serializeError(err));
    throw err;
  }
}

process.on('uncaughtException', err => {
  logger.error('process.uncaught_exception', serializeError(err));
});

process.on('unhandledRejection', reason => {
  logger.error('process.unhandled_rejection', serializeError(reason));
});

app.whenReady().then(() => {
  initializeServices();
  createWindow();
  logger.info('app.ready');

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
