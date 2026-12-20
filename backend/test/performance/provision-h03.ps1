$ErrorActionPreference = 'Stop'
function Docker-Checked([string[]]$Arguments) {
  $result = & docker @Arguments 2>&1
  if ($LASTEXITCODE -ne 0) { throw 'H03 Docker operation failed (output suppressed)' }
  return $result
}
$private = Join-Path $env:LOCALAPPDATA 'SmartDesk\h03-qa'
if ((Test-Path -LiteralPath $private) -and @(Get-ChildItem -LiteralPath $private -Force).Count -ne 0) { throw 'H03 private directory contains files; inspect, do not overwrite' }
if (Get-NetTCPConnection -LocalPort 5435 -ErrorAction SilentlyContinue) { throw 'Port 5435 unavailable' }
if ((docker ps -a --format '{{.Names}}') -contains 'smartdesk-h03-qa-pg17') { throw 'Container exists' }
if ((docker volume ls --format '{{.Name}}') -contains 'smartdesk_h03_qa_pg17_data') { throw 'Volume exists' }
if ((docker network ls --format '{{.Name}}') -contains 'smartdesk-h03-qa-net') { throw 'Network exists' }
if ((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory -lt 1048576) { throw 'Host free memory below 1 GiB' }
if (-not (Test-Path -LiteralPath $private)) { New-Item -ItemType Directory -Path $private | Out-Null }
$account = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls $private /inheritance:r /grant:r "${account}:(OI)(CI)F" 'SYSTEM:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Private ACL failed' }
function Password { $bytes=New-Object byte[] 32; $rng=[Security.Cryptography.RandomNumberGenerator]::Create(); try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }; return [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant() }
$admin = Password; $migration = Password; $runtime = Password
[IO.File]::WriteAllText((Join-Path $private 'postgres-password'), $admin)
Docker-Checked @('network','create','--internal','smartdesk-h03-qa-net') | Out-Null
Docker-Checked @('volume','create','--label','smartdesk.scope=h03-benchmark','smartdesk_h03_qa_pg17_data') | Out-Null
Docker-Checked @('run','-d','--name','smartdesk-h03-qa-pg17','--network','smartdesk-h03-qa-net','--publish','127.0.0.1:5435:5432','--memory','384m','--cpus','2','--mount','type=volume,source=smartdesk_h03_qa_pg17_data,target=/var/lib/postgresql/data','--mount',"type=bind,source=$private,target=/run/h03-private,readonly",'-e','POSTGRES_PASSWORD_FILE=/run/h03-private/postgres-password','postgres@sha256:ff87138949ad9a46f32ff23bd6852b52ce024a13dffe9b4087be98292cdd3b4f') | Out-Null
$ready = $false
for ($i=0; $i -lt 60; $i++) {
  docker exec smartdesk-h03-qa-pg17 pg_isready -U postgres -d postgres *> $null
  if ($LASTEXITCODE -eq 0) { $ready=$true; break }; Start-Sleep -Seconds 1
}
if (-not $ready) { throw 'H03 startup timeout' }
$inspection = (Docker-Checked @('inspect','smartdesk-h03-qa-pg17') | ConvertFrom-Json)[0]
$mount = @($inspection.Mounts | Where-Object { $_.Destination -eq '/var/lib/postgresql/data' })
if ($mount.Count -ne 1 -or $mount[0].Name -ne 'smartdesk_h03_qa_pg17_data' -or $inspection.NetworkSettings.Networks.PSObject.Properties.Name -ne 'smartdesk-h03-qa-net') { throw 'H03 metadata mismatch' }
$bindings = @($inspection.NetworkSettings.Ports.'5432/tcp')
if ($bindings.Count -ne 1 -or $bindings[0].HostIp -ne '127.0.0.1' -or $bindings[0].HostPort -ne '5435') { throw 'H03 active loopback publication mismatch; stop before database provisioning' }
$cluster = (Docker-Checked @('exec','--user','postgres','smartdesk-h03-qa-pg17','pg_controldata','/var/lib/postgresql/data') | Select-String 'Database system identifier').ToString().Split(':')[-1].Trim()
if ($cluster -notmatch '^\d+$') { throw 'Independent cluster pin unavailable' }
# New-container local administrator only; no connection to either existing cluster.
$sql = @"
DO 'BEGIN IF current_database()<>''postgres'' OR current_user<>''postgres'' OR (pg_control_system()).system_identifier::text<>''$cluster'' OR current_setting(''data_directory'')<>''/var/lib/postgresql/data'' THEN RAISE EXCEPTION ''H03 identity mismatch''; END IF; END';
CREATE ROLE sdmigrate LOGIN PASSWORD '$migration' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE sdbenchqa LOGIN PASSWORD '$runtime' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE DATABASE sdbench OWNER sdmigrate;
REVOKE CONNECT ON DATABASE postgres, template1 FROM PUBLIC;
REVOKE ALL ON DATABASE sdbench FROM PUBLIC;
GRANT CONNECT ON DATABASE sdbench TO sdbenchqa;
"@
$sql | docker exec -i --user postgres smartdesk-h03-qa-pg17 psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres *> $null
if ($LASTEXITCODE -ne 0) { throw 'H03 role/database setup failed; output suppressed' }
$grant = 'GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO sdmigrate, sdbenchqa;'
$grant | docker exec -i --user postgres smartdesk-h03-qa-pg17 psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sdbench *> $null
if ($LASTEXITCODE -ne 0) { throw 'H03 read-only identity function grant failed' }
$ip = $inspection.NetworkSettings.Networks.'smartdesk-h03-qa-net'.IPAddress
$manifest = @{ container='smartdesk-h03-qa-pg17'; volume='smartdesk_h03_qa_pg17_data'; network='smartdesk-h03-qa-net'; clusterId=$cluster; serverHost=$ip; serverPort=5432; host='127.0.0.1'; port=5435; database='sdbench'; role='sdbenchqa'; image=$inspection.Image; dataDirectory='/var/lib/postgresql/data' }
$manifest | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $private 'identity.json') -Encoding UTF8
[IO.File]::WriteAllText((Join-Path $private 'runtime-dsn'), "postgresql://sdbenchqa:${runtime}@127.0.0.1:5435/sdbench")
[IO.File]::WriteAllText((Join-Path $private 'migration-dsn'), "postgresql://sdmigrate:${migration}@127.0.0.1:5435/sdbench")
'H03 dedicated container provisioned; private credentials and independent pins stored with restricted ACL. Migrations NOT YET RUN.'