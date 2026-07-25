import { IpcMain } from 'electron';
import { DocumentService } from '../services/document-service';
import { IndexingService } from '../services/indexing-service';
import { QaService } from '../services/qa-service';
import { IPC_CHANNELS } from '../shared/types';
import { logger, serializeError } from '../services/logger';

export interface Services {
  documentService: DocumentService;
  indexingService: IndexingService;
  qaService: QaService;
}

/**
 * Register an IPC handler with structured logging: every call logs duration,
 * every failure logs the error before rethrowing to the renderer.
 * Set quiet=true for high-frequency polling channels to skip success logs.
 */
function handleWithLogging(
  ipcMain: IpcMain,
  channel: string,
  fn: (...args: any[]) => unknown,
  options: { quiet?: boolean } = {}
) {
  ipcMain.handle(channel, async (_event, ...args: any[]) => {
    const start = Date.now();
    try {
      const result = await fn(...args);
      if (!options.quiet) {
        logger.info('ipc.handled', { channel, durationMs: Date.now() - start });
      }
      return result;
    } catch (err) {
      logger.error('ipc.failed', {
        channel,
        durationMs: Date.now() - start,
        ...serializeError(err),
      });
      throw err;
    }
  });
}

export function registerIpcHandlers(ipcMain: IpcMain, services: Services) {
  const { documentService, indexingService, qaService } = services;

  // Document operations
  handleWithLogging(ipcMain, IPC_CHANNELS.LIST_DOCUMENTS, () =>
    documentService.listDocuments()
  );

  handleWithLogging(ipcMain, IPC_CHANNELS.IMPORT_DOCUMENT, (filePath: string) =>
    documentService.importDocument(filePath)
  );

  handleWithLogging(ipcMain, IPC_CHANNELS.GET_DOCUMENT, (id: string) =>
    documentService.getDocument(id)
  );

  handleWithLogging(ipcMain, IPC_CHANNELS.DELETE_DOCUMENT, (id: string) =>
    documentService.deleteDocument(id)
  );

  // Indexing
  handleWithLogging(ipcMain, IPC_CHANNELS.START_INDEXING, (documentId?: string) =>
    indexingService.startIndexing(documentId)
  );

  handleWithLogging(
    ipcMain,
    IPC_CHANNELS.GET_INDEXING_STATUS,
    () => indexingService.getStatus(),
    { quiet: true }
  );

  handleWithLogging(
    ipcMain,
    IPC_CHANNELS.GET_CHUNKS,
    (documentId: string) => indexingService.getChunksForDocument(documentId),
    { quiet: true }
  );

  // Q&A
  handleWithLogging(ipcMain, IPC_CHANNELS.ASK_QUESTION, (question: string) =>
    qaService.ask(question)
  );

  handleWithLogging(ipcMain, IPC_CHANNELS.GET_HISTORY, () => qaService.getHistory());
}
