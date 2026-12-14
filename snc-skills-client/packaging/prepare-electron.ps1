param(
    [Parameter(Mandatory = $true)]
    [string]$Destination
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$version = '45.5.0'
$expectedHash = '20155c8b8aa5b1f575f3757bdf21490e0bac2f19a65a26ce9ba99bcf9f2c69bd'
$runtime = [IO.Path]::GetFullPath($Destination)
$exe = Join-Path $runtime 'SNC Workspace Client.exe'
$ready = Join-Path $runtime ".electron-$version-ready"
if ((Test-Path -LiteralPath $ready -PathType Leaf) -and
    (Test-Path -LiteralPath $exe -PathType Leaf)) {
    exit 0
}

$stage = Join-Path $runtime ('.electron-stage-' + [guid]::NewGuid().ToString('N'))
$archive = Join-Path $stage 'electron.zip'
$expanded = Join-Path $stage 'expanded'
try {
    New-Item -ItemType Directory -Path $stage | Out-Null
    $url = "https://github.com/electron/electron/releases/download/v$version/electron-v$version-win32-x64.zip"
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive -TimeoutSec 300
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedHash) {
        throw 'The downloaded Electron archive failed SHA-256 verification.'
    }
    Expand-Archive -LiteralPath $archive -DestinationPath $expanded
    Get-ChildItem -LiteralPath $expanded -File -Recurse | ForEach-Object {
        $relative = $_.FullName.Substring($expanded.Length + 1)
        if ($relative -eq 'electron.exe') { $relative = 'SNC Workspace Client.exe' }
        $target = Join-Path $runtime $relative
        New-Item -ItemType Directory -Path ([IO.Path]::GetDirectoryName($target)) -Force | Out-Null
        Move-Item -LiteralPath $_.FullName -Destination $target -Force
    }
    New-Item -ItemType File -Path $ready -Force | Out-Null
} catch {
    Write-Error -ErrorAction Continue $_
    exit 1
} finally {
    # This directory was created with a fresh GUID inside the app's own install directory.
    if (Test-Path -LiteralPath $stage -PathType Container) {
        $resolved = (Resolve-Path -LiteralPath $stage).Path
        if ([IO.Path]::GetDirectoryName($resolved) -eq $runtime -and
            [IO.Path]::GetFileName($resolved) -match '^\.electron-stage-[0-9a-f]{32}$') {
            Remove-Item -LiteralPath $resolved -Recurse -ErrorAction SilentlyContinue
        }
    }
}
