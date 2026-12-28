param(
    [Parameter(Mandatory)][string]$Cli,
    [Parameter(Mandatory)][string]$WorkDirectory
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$Cli = (Resolve-Path -LiteralPath $Cli).Path

function Expand-ReleasePlugin($item, $destination) {
    $url = "https://github.com/$($item.repository)/releases/download/$($item.tag)/$($item.asset)"
    $zip = "$destination.zip"
    Invoke-WebRequest -Uri $url -OutFile $zip
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $item.sha256) {
        throw "Release SHA-256 mismatch for $($item.id)."
    }

    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        # Check every entry before extracting any files, including Windows path syntax.
        foreach ($entry in $archive.Entries) {
            $path = $entry.FullName.Replace('\', '/')
            $isSymlink = (($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000
            $isReparsePoint = $entry.ExternalAttributes -band [IO.FileAttributes]::ReparsePoint
            if ($path.StartsWith('/') -or $path.Contains(':') -or $isSymlink -or $isReparsePoint -or
                $path.Split('/') -match '^\.\. *$') {
                throw "Unsafe ZIP entry in $($item.id): $path"
            }
        }
        [IO.Compression.ZipFileExtensions]::ExtractToDirectory($archive, $destination)
    } finally {
        $archive.Dispose()
    }
    $manifest = Get-Content -LiteralPath (Join-Path $destination 'litzio-plugin.json') -Raw | ConvertFrom-Json
    if (![object]::Equals($manifest.id, $item.id) -or
        ![object]::Equals($manifest.version, $item.tag.Substring(1)) -or
        ![object]::Equals($manifest.repository, "https://github.com/$($item.repository)")) {
        throw "Release manifest does not match the pin for $($item.id)."
    }
}

$local = @(foreach ($line in Get-Content -LiteralPath catalog-plugins.txt) {
    if (!$line.Trim()) { continue }
    $folder, $minSdk, $platform, $extra = -split $line
    if ($extra -or $folder -cnotmatch '^[a-z0-9]+(?:-[a-z0-9]+)*$') {
        throw "Invalid plugin folder entry: $line"
    }
    [pscustomobject]@{ folder = $folder; path = "plugins/$folder"; minSdk = $minSdk; platform = $platform }
})
if (!$local.Count -or @($local.folder | Sort-Object -Unique).Count -ne $local.Count) {
    throw 'catalog-plugins.txt must contain unique plugin folders.'
}
$external = @(foreach ($line in Get-Content -LiteralPath catalog-external.txt) {
    if (!$line.Trim() -or $line.TrimStart().StartsWith('#')) { continue }
    $id, $repository, $tag, $asset, $sha256, $minSdk, $platform, $extra = -split $line
    if ($extra -or $id -cnotmatch '^[a-z0-9]+(?:[.-][a-z0-9]+)*$' -or
        $repository -cnotmatch '^[A-Za-z0-9-]+/[A-Za-z0-9][A-Za-z0-9_.-]*$' -or
        $tag -cnotmatch '^v[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$' -or
        $asset -cnotmatch '^[A-Za-z0-9][A-Za-z0-9_.-]*\.zip$' -or $sha256 -notmatch '^[a-f0-9]{64}$') {
        throw "Invalid release pin: $line"
    }
    [pscustomobject]@{
        id = $id; path = "external-$id"; repository = $repository; tag = $tag; asset = $asset
        sha256 = $sha256; minSdk = $minSdk; platform = $platform
    }
})
if (@($external.id | Sort-Object -Unique).Count -ne $external.Count) {
    throw 'catalog-external.txt must contain unique plugin IDs.'
}
$items = $local + $external
foreach ($item in $items) {
    if ($item.minSdk -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$' -or $item.platform -cnotin @('any', 'win32-x64')) {
        throw "Invalid SDK version or platform: $item"
    }
}

$work = (New-Item -ItemType Directory -Path $WorkDirectory).FullName
$source = (New-Item -ItemType Directory -Path (Join-Path $work source)).FullName
$output = (New-Item -ItemType Directory -Path (Join-Path $work output)).FullName
$snapshot = Join-Path $work plugins.tar
$pluginPaths = @($local.path)
git archive --format=tar "--output=$snapshot" HEAD -- @pluginPaths
tar -xf $snapshot -C $source
Remove-Item -LiteralPath $snapshot

foreach ($item in $local) {
    $intro = Join-Path $source $item.path 'litzio-intro.json'
    if (!(Test-Path -LiteralPath $intro -PathType Leaf)) {
        throw "Missing litzio-intro.json for $($item.folder)."
    }
    $json = Get-Content -LiteralPath $intro -Raw -Encoding utf8
    if (!$json -or $json -notmatch '^\s*\{' -or !(Test-Json -Json $json -ErrorAction SilentlyContinue)) {
        throw "Invalid litzio-intro.json for $($item.folder)."
    }
}
foreach ($item in $external) {
    Expand-ReleasePlugin $item (Join-Path $source $item.path)
    if (!(Test-Path -LiteralPath (Join-Path $source $item.path 'litzio-intro.json') -PathType Leaf)) {
        Write-Warning "No litzio-intro.json for $($item.id)."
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
    foreach ($item in $items) {
        $options = @('--min-sdk', $item.minSdk)
        if ($item.platform -cne 'any') {
            $options += @('--platform', $item.platform)
        }
        Write-Host "Publishing $($item.path)"
        node $Cli plugins publish (Join-Path $source $item.path) --to $output @options --host $origin --json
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
    $catalog.plugins.Count -ne $items.Count) {
    throw 'The catalog has an unexpected format, name, or plugin count.'
}

$expectedFiles = @('plugins.json')
$report = @('| File | Bytes | Platform | SHA-256 |', '| --- | ---: | --- | --- |')
$report += "| plugins.json | $($indexFile.Length) | | |"
foreach ($item in $items) {
    $manifest = Get-Content -LiteralPath (Join-Path $source $item.path 'litzio-plugin.json') -Raw |
        ConvertFrom-Json
    $entries = @($catalog.plugins | Where-Object id -CEQ $manifest.id)
    if ($entries.Count -ne 1) {
        throw "Expected exactly one catalog entry for $($manifest.id)."
    }
    $entry = $entries[0]
    if ($entry.version -cne $manifest.version -or $entry.sha256 -cnotmatch '^[0-9a-f]{64}$' -or
        $entry.file -cne "$($manifest.id)--$($entry.sha256).litzio-plugin.tgz") {
        throw "Version, filename or hash is invalid for $($manifest.id)."
    }
    $bundle = Get-Item -LiteralPath (Join-Path $output $entry.file)
    $hash = (Get-FileHash -LiteralPath $bundle.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($hash -cne $entry.sha256) {
        throw "The SHA-256 does not match plugins.json for $($manifest.id)."
    }
    $metadata = tar -xOf $bundle.FullName litzio-bundle.json | ConvertFrom-Json
    if ($metadata.formatVersion -ne 1 -or $entry.targetPlatform -cne $item.platform -or
        $metadata.targetPlatform -cne $entry.targetPlatform -or
        $metadata.minSdkVersion -cne $entry.minSdkVersion -or
        $metadata.minHostVersion -cne $entry.minHostVersion -or
        $entry.minSdkVersion -cne $item.minSdk) {
        throw "The compatibility metadata is incorrect for $($manifest.id)."
    }
    $expectedFiles += $entry.file
    $report += "| $($bundle.Name) | $($bundle.Length) | $($entry.targetPlatform) | $hash |"
}
foreach ($extra in (& "$PSScriptRoot/catalog-extra-files.ps1" $output $catalog)) {
    $expectedFiles += $extra.Name
    $hash = (Get-FileHash -LiteralPath $extra.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $report += "| $($extra.Name) | $($extra.Length) | | $hash |"
}
if (Compare-Object $expectedFiles (Get-ChildItem -LiteralPath $output -Force -Name) -CaseSensitive) {
    throw 'The output folder differs from the catalog file list.'
}
$report | Write-Output
if ($env:GITHUB_STEP_SUMMARY) {
    $report | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Encoding utf8
}
