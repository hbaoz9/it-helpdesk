import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertConfig, assertMetadata, verifySql } from './h03-target.mjs';

const pins = { container:'smartdesk-h03-qa-pg17', volume:'smartdesk_h03_qa_pg17_data', network:'smartdesk-h03-qa-net', database:'sdbench', role:'sdbenchqa', host:'127.0.0.1', port:5435, serverPort:5432, serverHost:'172.20.0.2', clusterId:'123456789', image:'sha256:synthetic', dataDirectory:'/var/lib/postgresql/data' };
const dsn = 'postgresql://sdbenchqa:synthetic-only@127.0.0.1:5435/sdbench';
await test('explicit H03 runtime target accepted', () => assert.doesNotThrow(() => assertConfig('sdbench-h03', dsn, pins)));
/** @type {[string, string | undefined, string | undefined, typeof pins][]} */
const configCases = [
  ['missing opt-in', undefined, dsn, pins],
  ['H02 opt-in', 'sdtest', dsn, pins],
  ['missing DSN', 'sdbench-h03', undefined, pins],
  ['application port', 'sdbench-h03', dsn.replace('5435','5433'), pins],
  ['H02 port', 'sdbench-h03', dsn.replace('5435','5434'), pins],
  ['wrong role', 'sdbench-h03', dsn.replace('sdbenchqa:','postgres:'), pins],
  ['wrong database', 'sdbench-h03', dsn.replace('/sdbench','/postgres'), pins],
  ['URL options', 'sdbench-h03', dsn+'?schema=public', pins],
  ['shared volume pin', 'sdbench-h03', dsn, {...pins,volume:'it-helpdesk_pgdata'}],
  ['missing cluster pin', 'sdbench-h03', dsn, {...pins,clusterId:''}],
];
for (const [name, opt, url, identity] of configCases) await test(`configuration refuses ${name}`, () => assert.throws(() => assertConfig(opt,url,identity)));

function metadata() {
  const container = { Id:'h03', Image:pins.image, Mounts:[{Name:pins.volume,Source:'/private/h03',Destination:'/var/lib/postgresql/data',RW:true}],NetworkSettings:{ Networks:{[pins.network]:{IPAddress:pins.serverHost}}, Ports:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'5435'}]} } };
  return { container, net:{Internal:true,Containers:{h03:{}}}, containers:[container] };
}
await test('isolated metadata accepted', () => { const m=metadata(); assert.doesNotThrow(()=>assertMetadata(m.container,m.net,pins,m.containers)); });
/** @type {[string, (metadata: ReturnType<typeof metadata>) => unknown][]} */
const metadataCases = [
  ['empty published ports (observed live blocker)', m=>m.container.NetworkSettings.Ports['5432/tcp']=[]],
  ['missing published port', m=>delete m.container.NetworkSettings.Ports['5432/tcp']],
  ['wildcard bind', m=>m.container.NetworkSettings.Ports['5432/tcp'][0].HostIp='0.0.0.0'],
  ['non-internal network', m=>m.net.Internal=false],
  ['additional network peer', m=>m.net.Containers.other={}],
  ['shared volume', m=>m.containers.push({Id:'app',Mounts:[{Source:'/private/h03'}]})],
  ['wrong image', m=>m.container.Image='other'],
  ['wrong internal address', m=>m.container.NetworkSettings.Networks[pins.network].IPAddress='172.18.0.2'],
];
for (const [name, change] of metadataCases) await test(`metadata refuses ${name}`, ()=> { const m=metadata();change(m);assert.throws(()=>assertMetadata(m.container,m.net,pins,m.containers)); });

const identity = {db:'sdbench',role:'sdbenchqa',login:'sdbenchqa',host:pins.serverHost,port:5432,cluster:pins.clusterId,restricted:true,memberships:false,otherdb:false};
function fakeClient(row, peers=[]) {
  const calls=[];
  return { calls, async query(sql) { calls.push(sql);return {rows: sql.includes('FROM pg_roles')?[row]:sql.includes('FROM pg_stat_activity')?peers:[]}; } };
}
await test('SQL identity verification is read-only and rolled back', async()=> { const c=fakeClient(identity);await verifySql(c,pins);assert.equal(c.calls[0],'BEGIN READ ONLY');assert.equal(c.calls.at(-1),'ROLLBACK'); });
for (const [field,value] of [['db','application'],['role','postgres'],['login','postgres'],['host','172.18.0.2'],['cluster','wrong'],['restricted',false],['memberships',true],['otherdb',true]]) {
  await test(`SQL refuses ${field} mismatch`, async()=> { const c=fakeClient({...identity,[field]:value});await assert.rejects(verifySql(c,pins));assert.equal(c.calls.at(-1),'ROLLBACK'); });
}
await test('SQL refuses competing target clients', async()=> { const c=fakeClient(identity,[{}]);await assert.rejects(verifySql(c,pins)); });