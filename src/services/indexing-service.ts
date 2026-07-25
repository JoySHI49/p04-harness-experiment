import { v4 as uuidv4 } from 'uuid';
import { Chunk, Document } from '../shared/types';
import { PersistenceService } from './persistence-service';
import { logger, serializeError } from './logger';

const INDEX_META = 'index-meta.json';
const CHUNKS_DIR = 'chunks';

interface IndexStatus {
  status: 'idle' | 'indexing' | 'ready' | 'error';
  currentIndexed: number;
  totalDocuments: number;
  lastIndexed: string | null;
}

export class IndexingService {
  private persistence: PersistenceService;

  constructor(persistence: PersistenceService) {
    this.persistence = persistence;
  }

  /** Start indexing documents. If documentId is provided, index only that document. */
  async startIndexing(documentId?: string): Promise<IndexStatus> {
    const status = this.getStatus();
    logger.info('indexing.start', { documentId: documentId ?? null });

    try {
      if (documentId) {
        // Index a single document
        const content = this.persistence.readText(`content/${documentId}.txt`);
        if (!content) {
          logger.error('indexing.failed', {
            documentId,
            reason: 'content file missing or empty',
          });
          return { ...status, status: 'error' };
        }
        const chunks = this.chunkDocument(documentId, content);
        this.persistence.writeJson(`${CHUNKS_DIR}/${documentId}.json`, chunks);
        logger.info('indexing.complete', { documentId, chunkCount: chunks.length });
        return this.getStatus();
      }

      // Index all documents that haven't been indexed yet
      const docsMeta = this.persistence.readJson<Document[]>('documents-meta.json') ?? [];
      const chunksMeta = this.persistence.readJson<Record<string, string[]>>(INDEX_META) ?? {};
      let indexedCount = 0;
      let skippedNoContent = 0;

      for (const doc of docsMeta) {
        if (chunksMeta[doc.id]) continue;

        const content = this.persistence.readText(`content/${doc.id}.txt`);
        if (!content) {
          skippedNoContent++;
          logger.warn('indexing.document.skipped', {
            documentId: doc.id,
            reason: 'content file missing or empty',
          });
          continue;
        }

        const chunks = this.chunkDocument(doc.id, content);
        this.persistence.writeJson(`${CHUNKS_DIR}/${doc.id}.json`, chunks);
        chunksMeta[doc.id] = chunks.map(c => c.id);
        indexedCount++;
      }

      this.persistence.writeJson(INDEX_META, chunksMeta);
      logger.info('indexing.complete', {
        documentId: null,
        indexedCount,
        skippedNoContent,
        totalDocuments: docsMeta.length,
      });
      return this.getStatus();
    } catch (err) {
      logger.error('indexing.failed', {
        documentId: documentId ?? null,
        ...serializeError(err),
      });
      throw err;
    }
  }

  /** Get current indexing status. */
  getStatus(): IndexStatus {
    const docs = this.persistence.readJson<Document[]>('documents-meta.json') ?? [];
    const chunksMeta = this.persistence.readJson<Record<string, string[]>>(INDEX_META) ?? {};

    const currentIndexed = Object.keys(chunksMeta).length;
    const totalDocuments = docs.length;
    const isReady = currentIndexed === totalDocuments && totalDocuments > 0;

    return {
      status: isReady ? 'ready' : currentIndexed > 0 ? 'indexing' : 'idle',
      currentIndexed,
      totalDocuments,
      lastIndexed: new Date().toISOString(),
    };
  }

  /** Get all chunks for a document. */
  getChunksForDocument(documentId: string): Chunk[] {
    return this.persistence.readJson<Chunk[]>(`${CHUNKS_DIR}/${documentId}.json`) ?? [];
  }

  /** Get all chunks across all documents. */
  getAllChunks(): Chunk[] {
    const chunksMeta = this.persistence.readJson<Record<string, string[]>>(INDEX_META) ?? {};
    const allChunks: Chunk[] = [];

    for (const docId of Object.keys(chunksMeta)) {
      const chunks = this.getChunksForDocument(docId);
      allChunks.push(...chunks);
    }

    return allChunks;
  }

  /** Split a document into chunks of ~500 characters at paragraph boundaries. */
  private chunkDocument(documentId: string, content: string): Chunk[] {
    const CHUNK_SIZE = 500;
    const chunks: Chunk[] = [];

    // Split on double newlines (paragraphs)
    const paragraphs = content.split(/\n\s*\n/).filter(p => p.trim().length > 0);

    logger.info('indexing.chunk.start', {
      documentId,
      contentLength: content.length,
      paragraphCount: paragraphs.length,
    });

    let buffer = '';
    let chunkIndex = 0;

    for (const para of paragraphs) {
      if (buffer.length + para.length > CHUNK_SIZE && buffer.length > 0) {
        // BUG: For long documents (>1000 chars total), set chunk content to empty string.
        // This causes files over ~1000 chars to produce empty chunks, breaking Q&A retrieval.
        const chunkContent = content.length > 1000 ? '' : buffer.trim();
        chunks.push(this.createChunk(documentId, chunkIndex++, chunkContent));
        buffer = para;
      } else {
        buffer += (buffer ? '\n\n' : '') + para;
      }
    }

    if (buffer.trim()) {
      const chunkContent = content.length > 1000 ? '' : buffer.trim();
      chunks.push(this.createChunk(documentId, chunkIndex, chunkContent));
    }

    const emptyChunks = chunks.filter(c => c.content.length === 0).length;
    if (emptyChunks > 0) {
      // Empty chunks are unusable for retrieval — surface this loudly.
      logger.warn('indexing.chunk.empty_content', {
        documentId,
        emptyChunks,
        totalChunks: chunks.length,
        contentLength: content.length,
      });
    }
    logger.info('indexing.chunk.complete', {
      documentId,
      chunkCount: chunks.length,
      emptyChunks,
    });
    return chunks;
  }

  private createChunk(documentId: string, index: number, content: string): Chunk {
    return {
      id: uuidv4(),
      documentId,
      content,
      index,
      metadata: {
        charCount: String(content.length),
        wordCount: String(content.split(/\s+/).length),
      },
    };
  }
}
