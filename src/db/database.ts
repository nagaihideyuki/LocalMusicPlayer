export type SqlValue = string | number | null;

/**
 * What the app needs from SQLite: `ExpoDatabase` provides it on the device, `node:sqlite` in tests.
 *
 * All calls are synchronous. JavaScript runs on one thread, so nothing can slip in between the
 * statements of a transaction, for example a tap on "like" in the middle of an import batch.
 */
export abstract class Database {
  private inTransaction = false;

  /** Runs one or more statements that take no parameters. */
  abstract exec(sql: string): void;
  abstract run(sql: string, ...params: SqlValue[]): { changes: number; lastInsertRowId: number };
  abstract all<Row>(sql: string, ...params: SqlValue[]): Row[];
  abstract close(): void;

  get<Row>(sql: string, ...params: SqlValue[]): Row | undefined {
    return this.all<Row>(sql, ...params)[0];
  }

  /** Runs `work` completely or not at all. An inner transaction joins the outer one. */
  transaction<Result>(work: () => Result): Result {
    if (this.inTransaction) return work();
    this.exec('BEGIN IMMEDIATE');
    this.inTransaction = true;
    try {
      const result = work();
      this.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.exec('ROLLBACK');
      } catch {
        // SQLite may have rolled back by itself. The original error is the one that matters.
      }
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }
}
