import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DocumentService } from './document-service';
import { IndexingService } from './indexing-service';
import { PersistenceService } from './persistence-service';
import { QaService } from './qa-service';

describe('import -> index -> ask flow', () => {
  it('answers with citations after a document is imported and indexed', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-qa-test-'));
    const persistence = new PersistenceService(path.join(tmp, 'data'));
    const documentService = new DocumentService(persistence);
    const indexingService = new IndexingService(persistence);
    const qaService = new QaService(persistence, indexingService);

    const paragraph =
      'The retrieval plan describes how indexed chunks are matched against queries. '.repeat(6).trim();
    const sourceFile = path.join(tmp, 'retrieval-plan.md');
    fs.writeFileSync(sourceFile, Array.from({ length: 4 }, () => paragraph).join('\n\n'), 'utf-8');

    const doc = documentService.importDocument(sourceFile);
    await indexingService.startIndexing(doc.id);

    const response = await qaService.ask('How does retrieval work?');

    expect(response.citations.length).toBeGreaterThan(0);
    expect(response.citations[0].documentId).toBe(doc.id);
    expect(response.citations[0].excerpt.length).toBeGreaterThan(0);
    expect(response.confidence).toBeGreaterThan(0.5);
  });
});
