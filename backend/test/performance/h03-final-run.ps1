# Run from the repository root. Never provision, migrate or repair a target.
$ErrorActionPreference = 'Stop'
$env:SMARTDESK_H03_OPT_IN = 'sdbench-h03'
$node = (Get-Command node.exe).Source
$entry = Join-Path $PSScriptRoot 'h03-a6.mjs'
$baseline = Get-Content (Join-Path $PSScriptRoot 'h03-migration-baseline.json') -Raw | ConvertFrom-Json
function Invoke-H03([string[]]$StageArgs) {
    $output = & $node $entry @StageArgs
    if ($LASTEXITCODE -ne 0) { throw "H03 $($StageArgs -join ' ') did not complete" }
    $output | ConvertFrom-Json
}
function Confirm-Inventory {
    $proof = Invoke-H03 @('verify')
    if ($proof.result -ne 'PASS' -or $proof.schema -ne $baseline.schema) { throw 'Identity/schema gate failed' }
    foreach ($table in $baseline.counts.psobject.Properties) {
        if ($proof.counts.($table.Name) -ne $table.Value) { throw 'Baseline inventory gate failed' }
    }
    Write-Host 'H03 isolated identity, schema and baseline counts PASS'
}
Confirm-Inventory
try {
    foreach ($cell in @('100 smoke', '100 matrix', '1000 matrix', '10000 matrix')) {
        $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory
        if ($free -lt 1048576) { throw 'Host free memory below 1 GiB; no further load' }
        $size, $mode = $cell.Split(' ')
        $record = Invoke-H03 @('benchmark', $size, $mode)
        if ($record.cleanup -ne 'PASS') { throw 'Cleanup gate failed' }
        Write-Host "H03 $cell result=$($record.result) cases=$($record.cases.Count) cleanup=PASS hostFreeKiB=$free"
        if ($record.result -ne 'PASS') { throw 'Incomplete load gate; no further load' }
        foreach ($case in $record.cases) {
            if ($case.errors -ne 0 -or $case.p95Ms -gt 3000 -or $case.peakMemory.cgroup -gt 400MB) { throw 'Capacity gate; no further load' }
        }
    }
} finally { Confirm-Inventory }
