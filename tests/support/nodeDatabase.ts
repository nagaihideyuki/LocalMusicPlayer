import { Database, type SqlValue } from '@/db/database';
import { migrate } from '@/db/schema';

// Jest does not know this module yet, so it is fetched past its module system.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

/** The real SQLite engine behind the app's database interface. */
export class NodeDatabase extends Database {
  private readonly db;
  private readonly statements = new Map<string, ReturnType<InstanceType<typeof DatabaseSync>['prepare']>>();

  constructor(path = ':memory:') {
    super();
    this.db = new DatabaseSync(path);
  }

  exec(sql: string) {
    this.db.exec(sql);
  }

  run(sql: string, ...params: SqlValue[]) {
    const { changes, lastInsertRowid } = this.prepare(sql).run(...params);
    return { changes: Number(changes), lastInsertRowId: Number(lastInsertRowid) };
  }

  all<Row>(sql: string, ...params: SqlValue[]): Row[] {
    return this.prepare(sql)
      .all(...params)
      .map((row) => ({ ...row })) as Row[];
  }

  close() {
    this.db.close();
  }

  private prepare(sql: string) {
    const statement = this.statements.get(sql) ?? this.db.prepare(sql);
    this.statements.set(sql, statement);
    return statement;
  }
}

export function openTestDatabase(path?: string): NodeDatabase {
  const db = new NodeDatabase(path);
  migrate(db);
  return db;
}
