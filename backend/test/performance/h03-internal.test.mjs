import { test } from 'node:test';
import assert from 'node:assert/strict';
import { internalConfig, assertInternalMetadata, runnerName, limits } from './h03-internal.mjs';
const pins = {container:'smartdesk-h03-qa-pg17',volume:'smartdesk_h03_qa_pg17_data',network:'smartdesk-h03-qa-net',database:'sdbench',role:'sdbenchqa',host:'127.0.0.1',port:5435,serverPort:5432,serverHost:'172.20.0.2',clusterId:'123456789',image:'sha256:'+'a'.repeat(64),dataDirectory:'/var/lib/postgresql/data'};
const dsn = 'postgresql://sdbenchqa:synthetic-only@127.0.0.1:5435/sdbench';
await test('internal endpoint is derived only from explicit validated H03 pins',()=>{
  const u = new URL(internalConfig('sdbench-h03',dsn,pins));
  assert.equal(u.hostname,pins.serverHost); assert.equal(u.port,'5432');
  assert.equal(pins.host,'127.0.0.1');
});
/** @type {[string, string | undefined, string | undefined, typeof pins][]} */
const configCases = [
  ['missing opt-in',undefined,dsn,pins],['missing DSN','sdbench-h03',undefined,pins],
  ['H02 endpoint','sdbench-h03',dsn.replace('5435','5434'),pins],
  ['wrong role','sdbench-h03',dsn.replace('sdbenchqa:','sdmigrate:'),pins],
  ['external pin','sdbench-h03',dsn,{...pins,serverHost:'example.com'}],
  ['unpinned image','sdbench-h03',dsn,{...pins,image:'postgres:17'}],
];
for (const [name,opt,url,p] of configCases) await test('internal config refuses '+name,()=>assert.throws(()=>internalConfig(opt,url,p)));
function fixture() {
  const runtime={dbId:'db',runnerId:'123456789012'+'a'.repeat(52),networkId:'net',image:'sha256:'+'b'.repeat(64)};
  const networks=ip=>({[pins.network]:{NetworkID:'net',IPAddress:ip,Gateway:''}});
  const db={Id:'db',Image:pins.image,State:{Running:true},Mounts:[{Type:'volume',Name:pins.volume,Source:'/h03/data',Destination:pins.dataDirectory,RW:true}],
    HostConfig:{PortBindings:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'5435'}]}},NetworkSettings:{Networks:networks(pins.serverHost),Ports:{'5432/tcp':[]}}};
  const runner={Id:runtime.runnerId,Name:'/'+runnerName,Image:runtime.image,State:{Running:true},Mounts:[],
    Config:{User:'1000:1000',Hostname:runtime.runnerId.slice(0,12),Env:['NODE_ENV=production']},
    HostConfig:{NetworkMode:pins.network,ReadonlyRootfs:true,Privileged:false,Memory:limits.memory,NanoCpus:limits.nanoCpus,PidsLimit:limits.pids,
      PortBindings:{},CapDrop:['ALL'],Dns:['127.0.0.1'],SecurityOpt:['no-new-privileges'],RestartPolicy:{Name:'no'},LogConfig:{Type:'none'}},
    NetworkSettings:{Networks:networks('172.20.0.3'),Ports:{}}};
  const net={Id:'net',Name:pins.network,Driver:'bridge',Internal:true,Containers:{db:{IPv4Address:pins.serverHost+'/16'},[runner.Id]:{IPv4Address:'172.20.0.3/16'}}};
  return {db,net,runner,runtime,containers:[db,runner]};
}
const check=m=>assertInternalMetadata(m.db,m.net,m.runner,pins,m.runtime,m.containers);
await test('explicit two-peer internal topology accepted, no loopback publication required',()=>assert.equal(check(fixture()).runnerHost,'172.20.0.3'));
for (const [name,change] of [
  ['wrong DB id',m=>m.db.Id='other'],['DB stopped',m=>m.db.State.Running=false],
  ['DB image',m=>m.db.Image='other'],['DB volume',m=>m.db.Mounts[0].Name='app'],
  ['DB address',m=>m.db.NetworkSettings.Networks[pins.network].IPAddress='172.20.0.9'],
  ['DB default gateway',m=>m.db.NetworkSettings.Networks[pins.network].Gateway='172.20.0.1'],
  ['DB active public port',m=>m.db.NetworkSettings.Ports['5432/tcp']=[{HostIp:'0.0.0.0',HostPort:'5435'}]],
  ['DB requested public port',m=>m.db.HostConfig.PortBindings['5432/tcp'][0].HostIp='0.0.0.0'],
  ['noninternal network',m=>m.net.Internal=false],['wrong network identity',m=>m.net.Id='other'],
  ['third peer',m=>m.net.Containers.app={}],['missing DB peer',m=>delete m.net.Containers.db],
  ['runner id',m=>m.runner.Id='other'],['runner image',m=>m.runner.Image='other'],
  ['runner name',m=>m.runner.Name='/other'],['runner stopped',m=>m.runner.State.Running=false],
  ['runner root',m=>m.runner.Config.User='0'],['runner hostname',m=>m.runner.Config.Hostname='other'],
  ['runner extra network',m=>m.runner.NetworkSettings.Networks.bridge={}],
  ['runner default gateway',m=>m.runner.NetworkSettings.Networks[pins.network].Gateway='172.20.0.1'],
  ['runner public ports',m=>m.runner.HostConfig.PortBindings={'5432/tcp':[{}]}],
  ['runner socket mount',m=>m.runner.Mounts.push({Destination:'/var/run/docker.sock'})],
  ['runner writable root',m=>m.runner.HostConfig.ReadonlyRootfs=false],
  ['runner privileged',m=>m.runner.HostConfig.Privileged=true],
  ['runner host PID',m=>m.runner.HostConfig.PidMode='host'],['runner host IPC',m=>m.runner.HostConfig.IpcMode='host'],
  ['runner memory',m=>m.runner.HostConfig.Memory=0],['runner CPU',m=>m.runner.HostConfig.NanoCpus=0],
  ['runner pids',m=>m.runner.HostConfig.PidsLimit=0],['runner capabilities',m=>m.runner.HostConfig.CapDrop=[]],
  ['runner capability addition',m=>m.runner.HostConfig.CapAdd=['NET_ADMIN']],
  ['runner privileges',m=>m.runner.HostConfig.SecurityOpt=[]],
  ['runner external DNS',m=>m.runner.HostConfig.Dns=['8.8.8.8']],
  ['runner app fallback',m=>m.runner.Config.Env.push('DATABASE_URL=synthetic')],
  ['runner proxy',m=>m.runner.Config.Env.push('HTTPS_PROXY=synthetic')],
  ['runner restart',m=>m.runner.HostConfig.RestartPolicy.Name='always'],
  ['runner logs',m=>m.runner.HostConfig.LogConfig.Type='json-file'],
  ['shared volume',m=>m.containers.push({Id:'app',Mounts:[{Source:'/h03/data'}]})],
  ['missing metadata',m=>delete m.runner.NetworkSettings],
]) await test('internal metadata refuses '+name,()=>{const m=fixture();change(m);assert.throws(()=>check(m));});