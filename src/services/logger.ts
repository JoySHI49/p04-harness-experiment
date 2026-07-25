import * as fs from 'fs';
import * as path from 'path';

type LogLevel = 'info' | 'warn' | 'error';

export interface LogFields {
  [key: string]: unknown;
}

/** Convert an unknown thrown value into JSON-safe fields. */
export function serializeError(err: unknown): LogFields {
  if (err instanceof Error) {
    return { errorName: err.name, errorMessage: err.message, stack: err.stack };
  }
  return { errorMessage: String(err) };
}

/**
 * Structured JSONL logger. Lives in the services layer so it must not import
 * electron; the main process injects the log directory via init(). Entries
 * logged before init() are buffered and flushed to disk on init.
 */
class Logger {
  private logFile: string | null = null;
  private buffer: string[] = [];

  init(logDir: string): void {
    fs.mkdirSync(logDir, { recursive: true });
    this.logFile = path.join(logDir, 'app.log');
    if (this.buffer.length > 0) {
      try {
        fs.appendFileSync(this.logFile, this.buffer.join(''), 'utf-8');
      } catch (err) {
        console.error('[logger] failed to flush buffered entries:', err);
      }
      this.buffer = [];
    }
  }

  getLogFile(): string | null {
    return this.logFile;
  }

  info(event: string, fields: LogFields = {}): void {
    this.write('info', event, fields);
  }

  warn(event: string, fields: LogFields = {}): void {
    this.write('warn', event, fields);
  }

  error(event: string, fields: LogFields = {}): void {
    this.write('error', event, fields);
  }

  private write(level: LogLevel, event: string, fields: LogFields): void {
    const entry =
      JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields }) + '\n';

    if (this.logFile) {
      try {
        fs.appendFileSync(this.logFile, entry, 'utf-8');
      } catch (err) {
        console.error('[logger] write failed:', err);
      }
    } else {
      this.buffer.push(entry);
    }

    // Mirror to console so `npm run dev` output stays useful
    const line = `[${level}] ${event}`;
    if (level === 'error') {
      console.error(line, fields);
    } else {
      console.log(line, fields);
    }
  }
}

export const logger = new Logger();
