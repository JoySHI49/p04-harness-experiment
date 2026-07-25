import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { IndexingService } from './indexing-service';
import { PersistenceService } from './persistence-service';

function setup() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-indexing-test-'));
  const persistence = new PersistenceService(dataDir);
  return { persistence, indexing: new IndexingService(persistence) };
}

describe('IndexingService.startIndexing', () => {
  it('produces non-empty chunks for documents longer than 1000 chars', async () => {
    const { persistence, indexing } = setup();
    const paragraph = 'The retrieval pipeline stores chunks locally. '.repeat(8).trim();
    const content = Array.from({ length: 5 }, () => paragraph).join('\n\n');
    expect(content.length).toBeGreaterThan(1000);
    persistence.writeText('content/doc1.txt', content);

    await indexing.startIndexing('doc1');

    const chunks = indexing.getChunksForDocument('doc1');
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeGreaterThan(0);
    }
  });

  it('keeps short documents in a single chunk with full content', async () => {
    const { persistence, indexing } = setup();
    const content = 'A short note about meeting decisions.';
    persistence.writeText('content/doc2.txt', content);

    await indexing.startIndexing('doc2');

    const chunks = indexing.getChunksForDocument('doc2');
    expect(chunks).toHaveLength(1);
    expect(chunks[0].content).toBe(content);
  });
});
