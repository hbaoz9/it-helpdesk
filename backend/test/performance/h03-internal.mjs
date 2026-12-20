import { assertConfig } from './h03-target.mjs';

export const runnerName = 'smartdesk-h03-runtime';
export const limits = { memory: 536870912, nanoCpus: 2000000000, pids: 64 };
const refuse = () => { throw Error('H03 internal topology refused'); };
export function internalConfig(optIn, dsn, pins) {
  // Validate the original private configuration without modifying its pins.
  assertConfig(optIn, dsn, pins);
  if (!/^sha256:[a-f0-9]{64}$/.test(pins.image) || !/^172\.\d+\.\d+\.\d+$/.test(pins.serverHost)) refuse();
  const u = new URL(dsn);
  u.hostname = pins.serverHost;
  u.port = String(pins.serverPort);
  return u.href;
}
export function assertInternalMetadata(db, net, runner, pins, runtime, containers) {
  const dn = db.NetworkSettings.Networks, rn = runner.NetworkSettings.Networks;
  const data = db.Mounts.filter(m => m.Destination === pins.dataDirectory);
  const noPorts = c => Object.values(c.NetworkSettings.Ports || {}).every(v => v === null || (Array.isArray(v) && v.length === 0));
  const single = n => Object.keys(n).length === 1 && n[pins.network]?.NetworkID === net.Id;
  if (db.Id !== runtime.dbId || db.Image !== pins.image || !db.State.Running ||
      data.length !== 1 || data[0].Type !== 'volume' || data[0].Name !== pins.volume || !data[0].RW ||
      !single(dn) || dn[pins.network].IPAddress !== pins.serverHost || dn[pins.network].Gateway ||
      !noPorts(db) || net.Id !== runtime.networkId || net.Name !== pins.network || !net.Internal || net.Driver !== 'bridge') refuse();
  const requested = db.HostConfig.PortBindings;
  if (Object.keys(requested).length !== 1 || requested['5432/tcp']?.length !== 1 ||
      requested['5432/tcp'][0].HostIp !== '127.0.0.1' || requested['5432/tcp'][0].HostPort !== '5435') refuse();
  if (runner.Id !== runtime.runnerId || runner.Name !== '/' + runnerName || runner.Image !== runtime.image || !runner.State.Running ||
      !single(rn) || !rn[pins.network].IPAddress || rn[pins.network].Gateway || !noPorts(runner) ||
      runner.Mounts.length || runner.Config.User !== '1000:1000' || runner.Config.Hostname !== runner.Id.slice(0,12) ||
      runner.HostConfig.NetworkMode !== pins.network || !runner.HostConfig.ReadonlyRootfs || runner.HostConfig.Privileged ||
      runner.HostConfig.PidMode || runner.HostConfig.IpcMode === 'host' || runner.HostConfig.Devices?.length ||
      runner.HostConfig.CapAdd?.length || runner.HostConfig.ExtraHosts?.length || JSON.stringify(runner.HostConfig.Dns) !== '["127.0.0.1"]' ||
      runner.HostConfig.RestartPolicy?.Name !== 'no' || runner.HostConfig.LogConfig?.Type !== 'none' ||
      runner.HostConfig.Memory !== limits.memory || runner.HostConfig.NanoCpus !== limits.nanoCpus || runner.HostConfig.PidsLimit !== limits.pids ||
      runner.HostConfig.PortBindings && Object.keys(runner.HostConfig.PortBindings).length ||
      JSON.stringify(runner.HostConfig.CapDrop) !== '["ALL"]' ||
      !runner.HostConfig.SecurityOpt?.includes('no-new-privileges') ||
      runner.Config.Env.some(e => /^(DATABASE_URL|PGHOST|PGPORT|PGDATABASE|PGUSER|PGPASSWORD|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY)=/i.test(e))) refuse();
  const peers = Object.keys(net.Containers).sort();
  if (JSON.stringify(peers) !== JSON.stringify([db.Id,runner.Id].sort((a, b) => a < b ? -1 : a > b ? 1 : 0)) ||
      net.Containers[runner.Id].IPv4Address.split('/')[0] !== rn[pins.network].IPAddress) refuse();
  if (containers.some(c => c.Id !== db.Id && c.Mounts.some(m => m.Name === pins.volume || m.Source === data[0].Source))) refuse();
  return { runnerId: runner.Id, runnerHost: rn[pins.network].IPAddress, image: runner.Image, networkId: net.Id };
}