const fs = require('fs');
const { spawnSync } = require('child_process');
function loadEnv() {
  const vars = {};
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) vars[m[1]] = m[2].replace(/^"|"$/g, '');
  }
  return vars;
}
const vars = loadEnv();
const u = new URL(vars.DATABASE_URL); // session endpoint as-is (backend stopped during audit)
const res = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'diff',
  '--from-schema-datasource', 'prisma/schema.prisma', '--to-schema-datamodel', 'prisma/schema.prisma', '--exit-code'],
  { env: { ...process.env, DATABASE_URL: u.toString() }, encoding: 'utf8', timeout: 180000, maxBuffer: 10 * 1024 * 1024 });
const out = `${res.stdout || ''}\n${res.stderr || ''}`;
console.log(out.split(/\r?\n/).filter((l) => !/password/i.test(l)).slice(0, 60).join('\n'));
console.log(`EXIT:${res.status} (2 = differences found, expected due to SQL-only partial index)`);
