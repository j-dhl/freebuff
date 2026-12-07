const { spawnSync } = require('node:child_process')
const electronBinary = require('electron')
const smoke = [
  "const {DatabaseSync}=require('node:sqlite');",
  "const db=new DatabaseSync(':memory:');",
  "db.exec('CREATE TABLE t (id INTEGER); INSERT INTO t VALUES (1)');",
  "if(db.prepare('SELECT COUNT(*) n FROM t').get().n!==1)throw Error('SQLite unavailable');",
  "db.close();console.log('Electron built-in SQLite is ready')",
].join('')
const child = spawnSync(electronBinary, ['-e', smoke], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  encoding: 'utf8',
  timeout: 30000,
})
if (child.error || child.status !== 0) {
  console.error('Electron Node/SQLite smoke test failed:',child.error||child.stderr||child.stdout)
  process.exit(1)
}
console.log(child.stdout.trim())
