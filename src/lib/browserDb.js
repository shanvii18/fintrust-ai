// Browser bootstrap: loads the SQLite WASM binary bundled by Vite.
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { buildDatabase } from './db.js';

export async function initBrowserDb() {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  return buildDatabase(SQL);
}
