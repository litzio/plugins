param([Parameter(Mandatory)][string]$CatalogDirectory)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repo = $env:GITHUB_REPOSITORY
$tag = 'catalog-{0}-{1}' -f [DateTime]::UtcNow.ToString('yyyyMMdd'), $env:GITHUB_RUN_NUMBER
$catalog = Get-Content -LiteralPath (Join-Path $CatalogDirectory 'plugins.json') -Raw | ConvertFrom-Json
$files = @(Get-ChildItem -LiteralPath $CatalogDirectory -Force -File)
$fileNames = @('plugins.json') + $catalog.plugins.file
foreach ($extra in (& "$PSScriptRoot/catalog-extra-files.ps1" $CatalogDirectory $catalog)) {
    $fileNames += $extra.Name
}
if (Compare-Object $fileNames $files.Name -CaseSensitive) {
    throw 'The release assets differ from the verified catalog file list.'
}

$notes = @('리치오 공식 플러그인 배포처', '', '| 플러그인 | 버전 | 플랫폼 | SHA-256 |',
    '| --- | --- | --- | --- |')
foreach ($entry in $catalog.plugins) {
    $notes += "| $($entry.id) | $($entry.version) | $($entry.targetPlatform) | $($entry.sha256) |"
}
$existingRefs = gh api "repos/$repo/git/matching-refs/tags/$tag" | ConvertFrom-Json
if ($existingRefs.ref -ccontains "refs/tags/$tag") {
    throw "Tag $tag already exists."
}
$existingTags = gh api --paginate "repos/$repo/releases?per_page=100" --jq '.[].tag_name'
if ($existingTags -ccontains $tag) {
    throw "A Release for $tag already exists. Inspect the existing Release before retrying."
}
$draft = @{
    tag_name = $tag
    target_commitish = $env:GITHUB_SHA
    name = $tag
    body = $notes -join "`n"
    draft = $true
    make_latest = 'false'
} | ConvertTo-Json | gh api --method POST "repos/$repo/releases" --input - | ConvertFrom-Json

$paths = $files.FullName
gh release upload $tag @paths --repo $repo
$assets = gh api "repos/$repo/releases/$($draft.id)/assets" | ConvertFrom-Json -NoEnumerate
if (Compare-Object $fileNames $assets.name -CaseSensitive) {
    throw 'The draft Release is missing assets or has additional files.'
}
foreach ($file in $files) {
    $asset = $assets | Where-Object name -CEQ $file.Name
    $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($asset.state -ne 'uploaded' -or $asset.size -ne $file.Length -or
        $asset.digest -cne "sha256:$hash") {
        throw "The uploaded Release asset failed verification: $($file.Name)"
    }
}

gh api --method PATCH "repos/$repo/releases/$($draft.id)" `
    -F draft=false -f make_latest=true --jq .html_url
