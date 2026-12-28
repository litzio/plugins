param([string]$Directory, $Catalog)

# Older versions of Litzio publish only the index and bundles.
$names = @('plugins.extensions.json') + @(foreach ($entry in $Catalog.plugins) {
    "$($entry.id)--$($entry.sha256).about.json"
})
Get-ChildItem -LiteralPath $Directory -Force -File | Where-Object { $names -ccontains $_.Name }
