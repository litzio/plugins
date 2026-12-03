param(
    [Parameter(Mandatory)][string]$Cli,
    [Parameter(Mandatory)][string]$WorkDirectory
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$Cli = (Resolve-Path -LiteralPath $Cli).Path
$folders = @(Get-Content -LiteralPath catalog-plugins.txt | ForEach-Object { $_.Trim() } | Where-Object { $_ })
if (!$folders.Count -or @($folders | Sort-Object -Unique).Count -ne $folders.Count -or
    $folders -notmatch '^[a-z0-9]+(?:-[a-z0-9]+)*$') {
    throw 'catalog-plugins.txt must contain unique plugin folder names.'
}

$work = (New-Item -ItemType Directory -Path $WorkDirectory).FullName
$source = (New-Item -ItemType Directory -Path (Join-Path $work source)).FullName
$output = (New-Item -ItemType Directory -Path (Join-Path $work output)).FullName
$snapshot = Join-Path $work plugins.tar
$pluginPaths = $folders | ForEach-Object { "plugins/$_" }
git archive --format=tar "--output=$snapshot" HEAD -- @pluginPaths
tar -xf $snapshot -C $source
Remove-Item -LiteralPath $snapshot

# Only Excalidraw needs a build. Its build dependencies must stay out of the catalog.
if ($folders -contains 'excalidraw') {
    Push-Location (Join-Path $source 'plugins/excalidraw')
    try {
        npm ci
        npm run build
        npm ci --omit=dev
    } finally {
        Pop-Location
    }
}

# The CLI requires a concrete port. Match the listener PID before issuing any commands.
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
try {
    $port = $listener.LocalEndpoint.Port
} finally {
    $listener.Stop()
}
$origin = "http://127.0.0.1:$port"
$dataDir = (New-Item -ItemType Directory -Path (Join-Path $work data)).FullName
$stdout = Join-Path $work host.stdout.log
$stderr = Join-Path $work host.stderr.log
$arguments = @('"{0}"' -f $Cli) + @('daemon', 'run', '--host', '127.0.0.1',
    '--port', "$port", '--root', ('"{0}"' -f $work))
$daemon = Start-Process -FilePath (Get-Command node).Source -ArgumentList $arguments `
    -Environment @{ LITZIO_DATA_DIR = $dataDir; LITZIO_ASSISTANT_CWD = $work } `
    -WorkingDirectory $work -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $stdout -RedirectStandardError $stderr

try {
    $deadline = [DateTime]::UtcNow.AddSeconds(60)
    do {
        if ($daemon.HasExited) {
            throw "Litzio Host exited with status $($daemon.ExitCode)."
        }
        $socket = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $port -State Listen `
            -ErrorAction SilentlyContinue
        if ($socket) {
            if ($socket.OwningProcess -ne $daemon.Id) {
                throw 'The loopback port is held by another process.'
            }
            Invoke-RestMethod -Uri "$origin/api/host-capabilities" -TimeoutSec 5 | Out-Null
            break
        }
        Start-Sleep -Milliseconds 250
    } while ([DateTime]::UtcNow -lt $deadline)
    if (!$socket) {
        throw 'The isolated Litzio Host did not become ready.'
    }

    node $Cli plugins sources create $output --name '리치오 공식' --host $origin --json
    foreach ($folder in $folders) {
        $plugin = Join-Path $source "plugins/$folder"
        $options = @()
        if ($folder -eq 'meeting-notes') {
            # The Windows-only engine is downloaded on first use, outside the bundle.
            $options = @('--platform', 'win32-x64', '--min-sdk', '0.31.0')
        }
        Write-Host "Publishing $folder"
        node $Cli plugins publish $plugin --to $output @options --host $origin --json
    }
} catch {
    Get-Content -LiteralPath $stdout, $stderr -Tail 30
    throw
} finally {
    if (!$daemon.HasExited) {
        $daemon.Kill($true)
        $daemon.WaitForExit()
    }
}

$indexFile = Get-Item -LiteralPath (Join-Path $output 'plugins.json')
$catalog = Get-Content -LiteralPath $indexFile.FullName -Raw | ConvertFrom-Json
if ($catalog.formatVersion -ne 1 -or $catalog.name -cne '리치오 공식' -or
    $catalog.plugins.Count -ne $folders.Count) {
    throw 'The catalog has an unexpected format, name, or plugin count.'
}

$expectedFiles = @('plugins.json')
$report = @('| File | Bytes | Platform | SHA-256 |', '| --- | ---: | --- | --- |')
$report += "| plugins.json | $($indexFile.Length) | | |"
foreach ($folder in $folders) {
    $manifest = Get-Content -LiteralPath (Join-Path $source "plugins/$folder/litzio-plugin.json") -Raw |
        ConvertFrom-Json
    $entries = @($catalog.plugins | Where-Object id -CEQ $manifest.id)
    if ($entries.Count -ne 1) {
        throw "Expected exactly one catalog entry for $($manifest.id)."
    }
    $entry = $entries[0]
    if ($entry.version -cne $manifest.version -or $entry.sha256 -cnotmatch '^[0-9a-f]{64}$' -or
        $entry.file -cne "$($manifest.id)--$($entry.sha256).litzio-plugin.tgz") {
        throw "Version, filename or hash is invalid for $folder."
    }
    $bundle = Get-Item -LiteralPath (Join-Path $output $entry.file)
    $hash = (Get-FileHash -LiteralPath $bundle.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($hash -cne $entry.sha256) {
        throw "The SHA-256 does not match plugins.json for $folder."
    }
    $metadata = tar -xOf $bundle.FullName litzio-bundle.json | ConvertFrom-Json
    if ($metadata.formatVersion -ne 1 -or $entry.targetPlatform -cnotin @('any', 'win32-x64') -or
        $metadata.targetPlatform -cne $entry.targetPlatform -or
        $metadata.minSdkVersion -cne $entry.minSdkVersion -or
        $metadata.minHostVersion -cne $entry.minHostVersion -or
        ($folder -eq 'meeting-notes' -and
            ($entry.targetPlatform -cne 'win32-x64' -or $entry.minSdkVersion -cne '0.31.0'))) {
        throw "The compatibility metadata is incorrect for $folder."
    }
    $expectedFiles += $entry.file
    $report += "| $($bundle.Name) | $($bundle.Length) | $($entry.targetPlatform) | $hash |"
}
if (Compare-Object $expectedFiles (Get-ChildItem -LiteralPath $output -Force -Name) -CaseSensitive) {
    throw 'The output folder differs from the catalog file list.'
}
$report | Write-Output
if ($env:GITHUB_STEP_SUMMARY) {
    $report | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Encoding utf8
}
