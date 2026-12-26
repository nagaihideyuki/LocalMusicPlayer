import { openDatabaseSync, type SQLiteDatabase, type SQLiteStatement } from 'expo-sqlite';

import { Database, type SqlValue } from './database';

export class ExpoDatabase extends Database {
  private readonly db: SQLiteDatabase;
  /** The app uses a fixed set of statements, so each one is prepared once and kept. */
  private readonly statements = new Map<string, SQLiteStatement>();

  constructor(name: string) {
    super();
    this.db = openDatabaseSync(name);
  }

  exec(sql: string) {
    this.db.execSync(sql);
  }

  run(sql: string, ...params: SqlValue[]) {
    const { changes, lastInsertRowId } = this.prepare(sql).executeSync(params);
    return { changes, lastInsertRowId };
  }

  all<Row>(sql: string, ...params: SqlValue[]): Row[] {
    return this.prepare(sql).executeSync<Row>(params).getAllSync();
  }

  close() {
    for (const statement of this.statements.values()) statement.finalizeSync();
    this.statements.clear();
    this.db.closeSync();
  }

  private prepare(sql: string): SQLiteStatement {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepareSync(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }
}
