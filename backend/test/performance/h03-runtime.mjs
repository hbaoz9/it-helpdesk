import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readPrivate } from './h03-target.mjs';
import { internalConfig, assertInternalMetadata, runnerName, limits } from './h03-internal.mjs';

const root = import.meta.dirname;
const base = 'node@sha256:91acba91b842bec0bf7ea6f5e09c644c7ccad72c4996ed9616d861d1c7cd60d4';
const files = ['Dockerfile.h03','h03-target.mjs','h03-internal.mjs','h03-runtime-check.mjs'];
const fingerprint = () => createHash('sha256').update(files.map(f=>readFileSync(join(root,f))).join('\n')).digest('hex');
const docker = (args, input, timeout=20000) => {
  const r = spawnSync('docker',args,{input,encoding:'utf8',timeout,windowsHide:true,maxBuffer:4*1024*1024});
  if (r.status !== 0) throw Error('H03 Docker operation failed: '+args[0]+' (output suppressed)');
  return r.stdout.trim();
};
const inspect = name => JSON.parse(docker(['inspect',name]))[0];
try {
  if (process.env.SMARTDESK_H03_OPT_IN !== 'sdbench-h03') throw Error('H03 explicit opt-in required');
  const mode = process.argv[2];
  if (mode === 'prepare') {
    const context = mkdtempSync(join(tmpdir(),'smartdesk-h03-image-'));
    const original = JSON.parse(readFileSync(join(root,'../../package-lock.json'),'utf8'));
    const packages = {'':{name:'smartdesk-h03-runtime',version:'1.0.0',dependencies:{pg:'8.23.1'}}};
    const visit = name => {
      const key = 'node_modules/'+name;
      if (packages[key]) return;
      const entry = original.packages[key];
      if (!entry?.integrity || !entry.resolved?.startsWith('https://registry.npmjs.org/')) throw Error('Unpinned dependency');
      packages[key] = entry;
      for (const child of Object.keys({...entry.dependencies,...entry.optionalDependencies})) visit(child);
    };
    visit('pg');
    const lock = {name:'smartdesk-h03-runtime',version:'1.0.0',lockfileVersion:3,requires:true,packages};
    writeFileSync(join(context,'package.json'),JSON.stringify({...packages[''],private:true}));
    writeFileSync(join(context,'package-lock.json'),JSON.stringify(lock));
    for (const f of files) copyFileSync(join(root,f),join(context,f));
    docker(['build','--network=default','--build-arg','BASE='+base,'-f',join(context,'Dockerfile.h03'),'-t','smartdesk-h03-runtime:a5',context],undefined,240000);
    const image = inspect('smartdesk-h03-runtime:a5');
    const record = {base,image:image.Id,platform:image.Os+'/'+image.Architecture,sourceSha256:fingerprint(),
      dependencyLockSha256:createHash('sha256').update(JSON.stringify(lock)).digest('hex'),
      dependencies:Object.fromEntries(Object.entries(packages).filter(([k])=>k).map(([k,v])=>[k,v.version])),limits};
    writeFileSync(join(root,'h03-runtime-image.json'),JSON.stringify(record,null,2)+'\n');
    console.log(JSON.stringify({status:'PASS',phase:'prepare',...record}));
  } else if (mode === 'verify') {
    const pins = JSON.parse(readPrivate('identity.json')), dsn = readPrivate('runtime-dsn');
    internalConfig(process.env.SMARTDESK_H03_OPT_IN,dsn,pins);
    const image = JSON.parse(readFileSync(join(root,'h03-runtime-image.json'),'utf8'));
    if (image.sourceSha256 !== fingerprint() || inspect(image.image).Id !== image.image) throw Error('Stale runtime image');
    const db = inspect(pins.container), net = JSON.parse(docker(['network','inspect',pins.network]))[0];
    if (!net.Internal || db.Image !== pins.image || Object.keys(net.Containers).some(id=>id!==db.Id)) throw Error('H03 preflight isolation mismatch');
    // H03-local read-only check only; no application configuration or other DB connection.
    if (db.Id !== 'e025e1d7ed5f0129932dc30e7739d89bea738e2117166fdd8c87f1c314810e8b' ||
        net.Id !== 'b276befbf52c93a0435c1dc205a17ce0f9a795426b42862394db22db0885a83d' ||
        db.Mounts.filter(m=>m.Type==='volume' && m.Name===pins.volume && m.Destination===pins.dataDirectory).length!==1) throw Error('Retained H03 resource identity mismatch');
    const admin = JSON.parse(docker(['exec','-u','postgres',pins.container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-d','sdbench','-c',
      "BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SELECT json_build_object('database',current_database(),'cluster',(pg_control_system()).system_identifier::text,'dataDirectory',current_setting('data_directory'),'publicTables',(SELECT count(*) FROM pg_tables WHERE schemaname='public')); ROLLBACK;"]));
    if (admin.database!==pins.database || admin.cluster!==pins.clusterId || admin.dataDirectory!==pins.dataDirectory) throw Error('H03 SQL directory identity mismatch');
    const existing = docker(['ps','-aq','--no-trunc','--filter','name=^/'+runnerName+'$']);
    let runnerId;
    if (existing) {
      const previous = JSON.parse(readFileSync(join(root,'h03-runtime-evidence.json'),'utf8'));
      const retained = inspect(existing);
      if (existing!==previous.runner.runnerId || retained.Image!==image.image || retained.State.Running || previous.dbId!==db.Id) throw Error('Unknown or active runtime refused');
      runnerId = existing;
    } else runnerId = docker(['create','--name',runnerName,'--network',pins.network,'--user','1000:1000',
      '--dns','127.0.0.1','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--memory',String(limits.memory),
      '--cpus','2','--pids-limit',String(limits.pids),'--restart=no','--log-driver=none',image.image]);
    const runtime = {runnerId,dbId:db.Id,networkId:net.Id,image:image.image};
    try {
      docker(['start',runnerId]);
      const check = () => {
        const ids = docker(['ps','-aq']).split(/\s+/).filter(Boolean);
        return assertInternalMetadata(inspect(pins.container),JSON.parse(docker(['network','inspect',pins.network]))[0],
          inspect(runnerId),pins,runtime,JSON.parse(docker(['inspect',...ids])));
      };
      const proof = check();
      const result = docker(['exec','-i',runnerId,'node','/opt/h03/h03-runtime-check.mjs'],
        JSON.stringify({optIn:process.env.SMARTDESK_H03_OPT_IN,dsn,pins,proof}),30000);
      check();
      const evidence = {checkedAt:new Date().toISOString(),...JSON.parse(result),limits,dbId:db.Id,volume:pins.volume,
        dataDirectory:admin.dataDirectory,publicTables:admin.publicTables,sourceSha256:image.sourceSha256};
      writeFileSync(join(root,'h03-runtime-evidence.json'),JSON.stringify(evidence,null,2)+'\n');
      console.log(JSON.stringify(evidence));
    } finally { docker(['stop','--time','5',runnerId],undefined,15000); }
  } else throw Error('Use prepare or verify');
} catch (e) { console.error(e.message); process.exitCode=1; }