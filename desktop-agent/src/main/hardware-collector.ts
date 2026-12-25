import { execFile } from 'node:child_process';
import * as os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { HardwareReading } from '../shared/hardware.js';

// Fixed local, read-only queries. No user/renderer/server data is put in this command.
const WINDOWS_PROBE = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$result = @{}
try {
  $os = Get-CimInstance -ClassName Win32_OperatingSystem -Property Caption,Version,BuildNumber,SystemDrive
  $result.osName = $os.Caption
  $result.osVersion = if ($os.Version -and $os.BuildNumber) { "$($os.Version) (build $($os.BuildNumber))" } else { $os.Version }
} catch {}
try {
  $drive = if ($os.SystemDrive) { $os.SystemDrive } else { $env:SystemDrive }
  if ($drive -match '^[A-Za-z]:$') {
    $volume = Get-CimInstance -ClassName Win32_LogicalDisk -Property Size,FreeSpace -Filter "DeviceID='$drive' AND DriveType=3"
    if ($null -ne $volume.Size) { $result.capacityBytes = [string]$volume.Size }
    if ($null -ne $volume.FreeSpace) { $result.freeBytes = [string]$volume.FreeSpace }
  }
} catch {}
try {
  $machine = Get-CimInstance -ClassName Win32_ComputerSystem -Property Manufacturer,Model
  $result.manufacturer = $machine.Manufacturer
  $result.model = $machine.Model
} catch {}
$result | ConvertTo-Json -Compress
`;

async function windowsCim(signal: AbortSignal): Promise<unknown> {
  const systemRoot = process.env.SystemRoot;
  if (!systemRoot || !path.win32.isAbsolute(systemRoot)) return null;
  const executable = path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await promisify(execFile)(executable, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(WINDOWS_PROBE, 'utf16le').toString('base64'),
  ], { timeout: 6000, maxBuffer: 8192, windowsHide: true, signal, encoding: 'utf8' });
  return JSON.parse(stdout.trim()) as unknown;
}

// Backend inventory DTO rejects text longer than 160 characters, so drop
// oversized readings here to keep the preview and submission identical.
const label = (value: unknown) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length > 0 && text.length <= 160 && !/\p{Cc}/u.test(text) ? text : undefined;
};
const bytes = (value: unknown, allowZero = false) => typeof value === 'string' &&
  /^(0|[1-9]\d{0,18})$/.test(value) && (allowZero || value !== '0') &&
  BigInt(value) <= 9_223_372_036_854_775_807n ? value : undefined;

export async function collectHardware(
  includeHostname: boolean,
  signal: AbortSignal,
  probe: (signal: AbortSignal) => Promise<unknown> = windowsCim,
): Promise<HardwareReading> {
  signal.throwIfAborted();
  const cpus = os.cpus();
  let result: unknown = null;
  if (process.platform === 'win32') {
    try { result = await probe(signal); } catch { signal.throwIfAborted(); }
  }
  signal.throwIfAborted();
  const cim = result && typeof result === 'object' && !Array.isArray(result)
    ? result as Record<string, unknown> : {};
  const capacityBytes = bytes(cim.capacityBytes);
  const free = bytes(cim.freeBytes, true);
  return {
    ...(includeHostname ? { hostname: label(os.hostname()) } : {}),
    osName: label(cim.osName) ?? (process.platform === 'win32' ? 'Windows' : label(os.type())),
    osVersion: label(cim.osVersion) ?? label(os.release()),
    cpuModel: label(cpus[0]?.model),
    logicalCpus: cpus.length > 0 && cpus.length <= 65536 ? cpus.length : undefined,
    ramBytes: bytes(String(os.totalmem())),
    capacityBytes,
    freeBytes: capacityBytes !== undefined && free !== undefined && BigInt(free) <= BigInt(capacityBytes) ? free : undefined,
    manufacturer: label(cim.manufacturer),
    model: label(cim.model),
  };
}
