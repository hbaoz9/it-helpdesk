import { readFileSync, writeFileSync, mkdtempSync, copyFileSync, cpSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = import.meta.dirname;
const backend = join(root, '../..');
const hash = value => createHash('sha256').update(value).digest('hex');
const base = 'node@sha256:91acba91b842bec0bf7ea6f5e09c644c7ccad72c4996ed9616d861d1c7cd60d4';
try {
  if (process.env.SMARTDESK_H03_OPT_IN !== 'sdbench-h03') throw Error('H03 explicit opt-in required');
  const context = mkdtempSync(join(tmpdir(), 'smartdesk-h03-a6-'));
  const files = [];
  const copy = (source, destination) => {
    cpSync(source, destination, { recursive: true });
    const collect = path => {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        if (entry.isDirectory()) collect(join(path, entry.name));
        else files.push([relative(context, join(path, entry.name)).replaceAll('\\', '/'), hash(readFileSync(join(path, entry.name)))]);
      }
    };
    collect(destination);
  };
  for (const name of ['package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.build.json', 'nest-cli.json']) {
    copyFileSync(join(backend, name), join(context, name));
    files.push([name, hash(readFileSync(join(context, name)))]);
  }
  copy(join(backend, 'src'), join(context, 'src'));
  copy(join(backend, 'prisma'), join(context, 'prisma'));
  // Whitelist tooling only: never copy private credentials, .env, evidence or dumps.
  const { mkdirSync } = await import('node:fs');
  mkdirSync(join(context, 'tooling'));
  for (const name of readdirSync(root).filter(n => /\.(mjs|ts)$/.test(n) && !n.endsWith('.test.mjs'))) {
    copyFileSync(join(root, name), join(context, 'tooling', name));
    files.push(['tooling/' + name, hash(readFileSync(join(root, name)))]);
  }
  // Sanitized migration counts/schema only, never credentials or raw logs.
  const baselinePath = join(root, 'h03-a6-migrate.json');
  const { existsSync } = await import('node:fs');
  if (existsSync(baselinePath)) {
    const migration = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const value = JSON.stringify({ schema: migration.schema, counts: migration.counts });
    writeFileSync(join(context, 'tooling', 'h03-migration-baseline.json'), value);
    files.push(['tooling/h03-migration-baseline.json', hash(value)]);
    writeFileSync(join(root, 'h03-migration-baseline.json'), value);
  }
  copyFileSync(join(root, 'Dockerfile.h03-a6'), join(context, 'Dockerfile'));
  files.push(['Dockerfile', hash(readFileSync(join(context, 'Dockerfile')))]);
  const r = spawnSync('docker', ['build', '--platform=linux/amd64', '--network=default', '--build-arg', 'BASE=' + base, '-t', 'smartdesk-h03-runtime:h03-final', context], { encoding: 'utf8', timeout: 600000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  if (r.status !== 0) {
    // Build context has no secrets; a bounded tail diagnoses routine build issues.
    console.error((r.stderr || r.stdout || '').slice(-6000));
    throw Error('H03 A6 image build failed');
  }
  const inspect = spawnSync('docker', ['image', 'inspect', 'smartdesk-h03-runtime:h03-final'], { encoding: 'utf8', timeout: 20000 });
  if (inspect.status !== 0) throw Error('Image inspection failed');
  const image = JSON.parse(inspect.stdout)[0];
  if (image.Os !== 'linux' || image.Architecture !== 'amd64') throw Error('Image platform mismatch');
  // Match the launcher's default string ordering when computing the attestation.
  const sortedFiles = files.sort((a, b) => {
    const left = String(a), right = String(b);
    return left < right ? -1 : left > right ? 1 : 0;
  });
  const record = { preparedAt: new Date().toISOString(), base, image: image.Id, platform: 'linux/amd64', lockSha256: hash(readFileSync(join(backend, 'package-lock.json'))), sourceSha256: hash(JSON.stringify(sortedFiles)), files: sortedFiles, migrationEngine: 'locked @prisma/engines postinstall; engine checksum verified by Prisma downloader', network: 'preparation outside retained internal network' };
  writeFileSync(join(root, 'h03-final-image.json'), JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify({ result: 'PASS', image: image.Id, platform: record.platform, sourceSha256: record.sourceSha256, files: files.length }));
} catch (error) { console.error(error.message); process.exitCode = 1; }
