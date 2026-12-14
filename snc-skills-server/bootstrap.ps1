# Uses the ready-made runtime a clone carries in offline\, or else installs Node.js with nvm-windows
# and Python with conda (Miniforge) inside <workspace>\.snc-tools; then hands over to setup-local.mjs. Nothing is installed system-wide and no administrator is needed.
# A blocked download source can be replaced by an internal mirror URL or a local file/folder: the
# value is asked once in the console (or read from SNC_MIRROR_* variables) and saved in
# <workspace>\.snc-tools\mirrors.env. Windows PowerShell 5.1 compatible.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
# Corporate proxies that use Windows sign-in.
if ([Net.WebRequest]::DefaultWebProxy) { [Net.WebRequest]::DefaultWebProxy.Credentials = [Net.CredentialCache]::DefaultNetworkCredentials }

$Server = Split-Path -Parent $MyInvocation.MyCommand.Path
$Workspace = Split-Path -Parent $Server
$Tools = Join-Path $Workspace '.snc-tools'
$Mirrors = Join-Path $Tools 'mirrors.env'
$NodeMajor = 22
$NodeMinimum = [version]'22.13.0'
$NvmVersion = '1.1.12'
New-Item -ItemType Directory -Force -Path $Tools | Out-Null

function Fail([string]$Message) { [Console]::Error.WriteLine($Message); exit 1 }
function Masked([string]$Value) { return ($Value -replace '//[^/@\s]+@', '//***@') }
function Is-Url([string]$Value) { return ($Value -match '^[A-Za-z][A-Za-z0-9+.-]*://') -or ($Value -match '^[\w.-]+@[\w.-]+:') }

# A clone carries ready-made runtimes in snc-skills-server\offline (see packaging/build-offline.sh):
# Node.js, Python (standard library only) and Electron. The Windows one is unpacked once
# into <workspace>\.snc-tools\runtime and used as it is, so nothing is installed or downloaded.
# SNC_OFFLINE=0 skips it and installs with nvm-windows and conda instead.
$Offline = Join-Path $Server 'offline'
$PartsList = Join-Path $Offline 'parts.txt'
$Runtime = Join-Path $Tools 'runtime'
$RuntimeReady = $false
function Join-Parts([string]$Target, [int]$Count, [string]$Output) {
  $stream = [IO.File]::Create($Output)
  try {
    for ($index = 1; $index -le $Count; $index++) {
      $part = [IO.File]::OpenRead($Target + '.' + $index.ToString('000'))
      try { $part.CopyTo($stream) } finally { $part.Close() }
    }
  } finally { $stream.Close() }
}
# rd is much faster than Remove-Item for the tens of thousands of files in a runtime.
function Remove-Tree([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return }
  & cmd.exe /d /c rd /s /q "$Path"
  if (Test-Path -LiteralPath $Path) { Remove-Item -LiteralPath $Path -Recurse -Force }
}
function Get-Sha256([string]$Path) {
  $stream = [IO.File]::OpenRead($Path)
  try { return -join ([Security.Cryptography.SHA256]::Create().ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) } finally { $stream.Close() }
}
if ($env:SNC_OFFLINE -ne '0' -and (Test-Path -LiteralPath $PartsList)) {
  foreach ($line in Get-Content -LiteralPath $PartsList -Encoding UTF8) {
    $field = -split $line
    if ($field.Count -ne 5 -or $field[0].StartsWith('#') -or ($field[1] -ne 'windows' -and $field[1] -ne 'any')) { continue }
    $target = Join-Path $Offline ($field[3] -replace '/', '\')
    $sum = $field[0].ToLowerInvariant()
    # The search bundle (embedding model, ONNX runtime): unpacked into .snc-tools\search, where the app and the
    # server load it when they have no node_modules or model of their own (snc-skills-client\semantic.mjs).
    if ($field[3] -like 'search-*') {
      if ($field[3] -like '*-x64.*' -and -not [Environment]::Is64BitOperatingSystem) { continue }
      $search = Join-Path $Tools 'search'
      $mark = Join-Path $search ('.archives\' + ($field[3] -replace '\.tar\.gz$', ''))
      if ((Test-Path -LiteralPath $mark) -and ((Get-Content -LiteralPath $mark -Raw).Trim() -eq $sum)) { continue }
      Write-Host ('[SNC] 검색 모델·런타임을 풉니다: ' + $field[3])
      $joining = Join-Path $Tools 'search.tar.gz.joining'
      Join-Parts $target ([int]$field[4]) $joining
      if ((Get-Sha256 $joining) -ne $sum) {
        Remove-Item -LiteralPath $joining -Force
        Fail ('검색 묶음 파일이 손상되었습니다: ' + $field[3] + ' (git pull 또는 다시 클론하세요)')
      }
      New-Item -ItemType Directory -Force -Path (Join-Path $search '.archives') | Out-Null
      Remove-Tree (Join-Path $search $(if ($field[3] -like 'search-model*') { 'models' } else { 'node_modules' }))
      & (Join-Path $env:SystemRoot 'System32\tar.exe') -xzf $joining -C $search
      $code = $LASTEXITCODE
      Remove-Item -LiteralPath $joining -Force
      if ($code -ne 0) { Fail ('검색 묶음을 풀지 못했습니다 (tar ' + $code + '): ' + $field[3]) }
      [IO.File]::WriteAllText($mark, $sum)
      continue
    }
    if ($field[3] -like 'runtime-windows-x64.*') {
      if (-not [Environment]::Is64BitOperatingSystem) { continue }
      $RuntimeReady = $true
      $stamp = Join-Path $Runtime '.archive'
      if ((Test-Path -LiteralPath $stamp) -and ([IO.File]::ReadAllText($stamp).Trim() -eq $sum)) { continue }
      # About 120,000 files (mostly precompiled Python). Antivirus scans each new file, so this can take
      # many minutes on an office PC; tar prints nothing by itself, so the count is shown while it runs.
      Write-Host '[SNC] 클론에 들어 있는 실행 환경을 풉니다(처음 한 번만). 파일이 약 12만 개라 PC 보안 검사에 따라 5~30분 걸릴 수 있습니다. 창을 닫지 마세요.'
      Write-Host '[SNC] 1/2 나뉜 파일을 합치고 손상 여부를 확인합니다.'
      $joining = Join-Path $Tools 'runtime.tar.gz.joining'
      Join-Parts $target ([int]$field[4]) $joining
      if ((Get-Sha256 $joining) -ne $sum) {
        Remove-Item -LiteralPath $joining -Force
        Fail ('실행 환경 파일이 손상되었습니다: ' + $field[3] + ' (git pull 또는 다시 클론하세요)')
      }
      $staging = $Runtime + '.new'
      if (Test-Path -LiteralPath $staging) {
        Write-Host '[SNC] 지난번에 풀다 만 폴더를 지웁니다.'
        Remove-Tree $staging
      }
      New-Item -ItemType Directory -Force -Path $staging | Out-Null
      Write-Host '[SNC] 2/2 파일을 풉니다.'
      # tar.exe ships with Windows 10 1803 and later. -v lists each entry ("x path"); counting those lines is the progress.
      $listing = Join-Path $Tools 'runtime-unpack'
      $tar = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\tar.exe') -NoNewWindow -PassThru `
        -ArgumentList ('-xvzf "' + $joining + '" -C "' + $staging + '" --strip-components 1') `
        -RedirectStandardError ($listing + '.err') -RedirectStandardOutput ($listing + '.out')
      $null = $tar.Handle  # Keeps ExitCode readable after the process ends.
      $clock = [Diagnostics.Stopwatch]::StartNew()
      $offsets = @{}
      $entries = 0
      $previous = 0
      $lastChange = 0
      $warned = $false
      $shown = 0
      $shownAt = 0
      while ($true) {
        $done = $tar.WaitForExit(2000)
        foreach ($file in @(($listing + '.err'), ($listing + '.out'))) {
          if (-not (Test-Path -LiteralPath $file)) { continue }
          $stream = New-Object IO.FileStream($file, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
          try {
            $position = [int64]$offsets[$file]
            $null = $stream.Seek($position, [IO.SeekOrigin]::Begin)
            $buffer = New-Object byte[] 1048576
            while (($read = $stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
              $entries += [Text.Encoding]::ASCII.GetString($buffer, 0, $read).Split([char]10).Count - 1
              $position += $read
            }
            $offsets[$file] = $position
          } finally { $stream.Close() }
        }
        $seconds = [int]$clock.Elapsed.TotalSeconds
        if ($entries -ne $previous) { $lastChange = $seconds; $warned = $false; $previous = $entries }
        if ($done) { break }
        if ($entries -ne $shown -and ($seconds - $shownAt -ge 10 -or $shown -eq 0)) {
          Write-Host ('[SNC]   {0:N0}개 풀림 / 약 122,000개 ({1}분 {2}초)' -f $entries, [int][Math]::Floor($seconds / 60), ($seconds % 60))
          $shown = $entries
          $shownAt = $seconds
        }
        if (-not $warned -and $seconds - $lastChange -ge 180) {
          Write-Host '[SNC]   3분 넘게 새 파일이 없습니다. 백신이 파일을 검사 중일 수 있으니 조금 더 기다려 주세요. OneDrive로 동기화되는 폴더(바탕 화면, 문서)라면 다른 폴더에 클론하는 편이 빠릅니다.'
          $warned = $true
        }
      }
      $code = $tar.ExitCode
      Remove-Item -LiteralPath $joining -Force
      if ($code -ne 0) {
        Get-Content -LiteralPath ($listing + '.err') -Tail 5 -ErrorAction SilentlyContinue | Where-Object { $_ -notmatch '^x ' } | ForEach-Object { [Console]::Error.WriteLine($_) }
        Fail ('실행 환경을 풀지 못했습니다 (tar ' + $code + '): ' + $staging)
      }
      Remove-Item -LiteralPath ($listing + '.err'), ($listing + '.out') -Force -ErrorAction SilentlyContinue
      Write-Host ('[SNC]   {0:N0}개를 모두 풀었습니다 ({1}분 {2}초).' -f $entries, [int][Math]::Floor($clock.Elapsed.TotalSeconds / 60), ([int]$clock.Elapsed.TotalSeconds % 60))
      [IO.File]::WriteAllText((Join-Path $staging '.archive'), $sum)
      Remove-Tree $Runtime
      [IO.Directory]::Move($staging, $Runtime)
      continue
    }
    if ((Test-Path -LiteralPath $target -PathType Leaf) -and (Get-Item -LiteralPath $target).Length -eq [int64]$field[2]) { continue }
    Write-Host ('[SNC] 오프라인 파일을 합칩니다: ' + $field[3])
    $joining = $target + '.joining'
    Join-Parts $target ([int]$field[4]) $joining
    if ((Get-Sha256 $joining) -ne $sum) {
      Remove-Item -LiteralPath $joining -Force
      Fail ('오프라인 파일이 손상되었습니다: ' + $field[3] + ' (git pull 또는 다시 클론하세요)')
    }
    Move-Item -LiteralPath $joining -Destination $target -Force
  }
}
# Both start paths: Node's fetch uses HTTP(S)_PROXY only when asked to; git, npm and pip read them already.
if ($env:HTTPS_PROXY -or $env:HTTP_PROXY) {
  $env:NODE_USE_ENV_PROXY = '1'
  # This computer's own addresses (server, app, work browser) never go through the proxy.
  $env:NO_PROXY = ((@($env:NO_PROXY -split ',') + @('127.0.0.1', 'localhost', '::1')) | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique) -join ','
}
if ($RuntimeReady) {
  $env:Path = (Join-Path $Runtime 'node') + ';' + $env:Path
  $env:SNC_PYTHON = Join-Path $Runtime 'python\python.exe'
  $env:SNC_ELECTRON = Join-Path $Runtime 'electron\electron.exe'
  & (Join-Path $Runtime 'node\node.exe') (Join-Path $Server 'setup-local.mjs') @args
  exit $LASTEXITCODE
}

# Saved answers fill only variables the caller did not set.
if (Test-Path -LiteralPath $Mirrors) {
  foreach ($line in Get-Content -LiteralPath $Mirrors -Encoding UTF8) {
    if ($line -match '^(SNC_MIRROR_[A-Z_]+)=(.+)$' -and -not [Environment]::GetEnvironmentVariable($Matches[1], 'Process')) {
      [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim(), 'Process')
    }
  }
}

function Save-Mirror([string]$Key, [string]$Value) {
  $lines = @()
  if (Test-Path -LiteralPath $Mirrors) { $lines = @(Get-Content -LiteralPath $Mirrors -Encoding UTF8 | Where-Object { $_ -notmatch ('^' + $Key + '=') }) }
  $lines += ($Key + '=' + $Value)
  [IO.File]::WriteAllText($Mirrors, (($lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false))
}

function Test-Url([string]$Url) {
  try {
    $request = [Net.HttpWebRequest]::Create($Url)
    $request.Method = 'GET'
    $request.AddRange(0, 0)
    $request.Timeout = 20000
    $request.AllowAutoRedirect = $true
    $response = $request.GetResponse()
    $response.Close()
    return $true
  } catch { return $false }
}

# Resolve-Mirror KEY DEFAULT LABEL PROBE: returns the first source PROBE accepts and exports it.
function Resolve-Mirror([string]$Key, [string]$Default, [string]$Label, [scriptblock]$Probe) {
  $value = [Environment]::GetEnvironmentVariable($Key, 'Process')
  $fromEnvironment = $value
  if (-not $value) { $value = $Default }
  while (-not (& $Probe $value)) {
    Write-Host ($Label + '에 연결할 수 없습니다: ' + (Masked $value))
    if ([Console]::IsInputRedirected) { Fail ('사내 미러 URL 또는 로컬 경로를 환경 변수 ' + $Key + ' 또는 ' + $Mirrors + '에 ' + $Key + '=<주소> 형식으로 지정하세요.') }
    $answer = (Read-Host '사내 미러 URL 또는 로컬 경로를 입력하세요 (Enter=다시 시도, q=중단)').Trim()
    if ($answer -eq 'q') { Fail ($Label + ' 준비를 중단했습니다.') }
    if ($answer) { $value = $answer }
  }
  if ($value -ne $Default -and $value -ne $fromEnvironment) { Save-Mirror $Key $value }
  [Environment]::SetEnvironmentVariable($Key, $value, 'Process')
  return $value
}

# URLs never reach Join-Path/Test-Path: Windows PowerShell treats 'https:' as a missing drive and stops.
function Get-Source([string]$Source, [string]$FileName, [string]$Target) {
  if (Is-Url $Source) {
    $url = $Source
    if (-not $url.EndsWith($FileName)) { $url = $url.TrimEnd('/') + '/' + $FileName }
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $Target
  } elseif (Test-Path -LiteralPath $Source -PathType Leaf) {
    Copy-Item -LiteralPath $Source -Destination $Target -Force
  } else {
    Copy-Item -LiteralPath (Join-Path $Source $FileName) -Destination $Target -Force
  }
}

function Test-Source([string]$Value, [string]$FileName) {
  if (Is-Url $Value) {
    if ($Value.EndsWith($FileName)) { return Test-Url $Value }
    return Test-Url ($Value.TrimEnd('/') + '/' + $FileName)
  }
  # A mistyped answer such as "x:y" must be rejected, not stop the script.
  try { return (Test-Path -LiteralPath $Value -PathType Leaf) -or (Test-Path -LiteralPath (Join-Path $Value $FileName) -PathType Leaf) } catch { return $false }
}

# ---- Node.js through nvm-windows ----
$NvmHome = Join-Path $Tools 'nvm'
$Nvm = Join-Path $NvmHome 'nvm.exe'
if (-not (Test-Path -LiteralPath $Nvm)) {
  $zipName = 'nvm-noinstall.zip'
  $source = Resolve-Mirror 'SNC_MIRROR_NVM_WINDOWS' ('https://github.com/coreybutler/nvm-windows/releases/download/' + $NvmVersion) 'nvm-windows 배포 파일' { param($v) Test-Source $v 'nvm-noinstall.zip' }
  $zip = Join-Path $Tools $zipName
  Get-Source $source $zipName $zip
  Expand-Archive -LiteralPath $zip -DestinationPath $NvmHome -Force
  Remove-Item -LiteralPath $zip -Force
  if (-not (Test-Path -LiteralPath $Nvm)) { Fail ('nvm.exe를 찾지 못했습니다: ' + $NvmHome) }
}

function Get-InstalledNode {
  $best = $null
  foreach ($folder in Get-ChildItem -LiteralPath $NvmHome -Directory -Filter ('v' + $NodeMajor + '.*') -ErrorAction SilentlyContinue) {
    $version = $null
    if ([version]::TryParse($folder.Name.Substring(1), [ref]$version) -and $version -ge $NodeMinimum -and
        (Test-Path -LiteralPath (Join-Path $folder.FullName 'node.exe')) -and (Test-Path -LiteralPath (Join-Path $folder.FullName 'npm.cmd'))) {
      if (-not $best -or $version -gt $best.Version) { $best = [pscustomobject]@{ Version = $version; Path = $folder.FullName } }
    }
  }
  return $best
}

# Same layout nvm-windows uses (<root>\vX.Y.Z), for local mirror folders or when "nvm install" is blocked.
function Install-NodeZip([string]$Mirror, [string]$Version) {
  $name = 'node-' + $Version + '-win-x64'
  $zip = Join-Path $Tools ($name + '.zip')
  $staging = Join-Path $Tools 'node-staging'
  (New-Object Net.WebClient).DownloadFile($Mirror + $Version + '/' + $name + '.zip', $zip)
  Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
  Expand-Archive -LiteralPath $zip -DestinationPath $staging -Force
  Remove-Item -LiteralPath (Join-Path $NvmHome $Version) -Recurse -Force -ErrorAction SilentlyContinue
  Move-Item -LiteralPath (Join-Path $staging $name) -Destination (Join-Path $NvmHome $Version)
  Remove-Item -LiteralPath $staging, $zip -Recurse -Force -ErrorAction SilentlyContinue
}

$node = Get-InstalledNode
if (-not $node) {
  $mirror = Resolve-Mirror 'SNC_MIRROR_NODE' 'https://nodejs.org/dist/' 'Node.js 배포 서버' { param($v) Test-Source $v 'index.json' }
  $localMirror = -not (Is-Url $mirror)
  if ($localMirror) { $mirror = ([Uri](Resolve-Path -LiteralPath $mirror).Path).AbsoluteUri }
  $mirror = $mirror.TrimEnd('/') + '/'
  $index = (New-Object Net.WebClient)
  $index.Encoding = [Text.Encoding]::UTF8
  $releases = $index.DownloadString($mirror + 'index.json') | ConvertFrom-Json
  $release = $releases | Where-Object { $_.version -like ('v' + $NodeMajor + '.*') -and $_.files -contains 'win-x64-zip' } | Select-Object -First 1
  if (-not $release) { Fail ('Node.js ' + $NodeMajor + ' Windows 배포본을 미러에서 찾지 못했습니다: ' + (Masked $mirror)) }
  # nvm-windows reads its settings next to nvm.exe; node_mirror points it at the chosen mirror.
  $settings = @('root: ' + $NvmHome, 'path: ' + (Join-Path $Tools 'nodejs'), 'arch: 64', 'proxy: none', 'node_mirror: ' + $mirror)
  if ($env:SNC_MIRROR_NVM_NPM) { $settings += ('npm_mirror: ' + $env:SNC_MIRROR_NVM_NPM) }
  [IO.File]::WriteAllText((Join-Path $NvmHome 'settings.txt'), (($settings -join "`r`n") + "`r`n"), (New-Object Text.UTF8Encoding $false))
  $env:NVM_HOME = $NvmHome
  $env:NVM_SYMLINK = Join-Path $Tools 'nodejs'
  if (-not $localMirror) {
    & $Nvm install $release.version.TrimStart('v') 64
    $node = Get-InstalledNode
  }
  if (-not $node) {
    Write-Host ('nvm 대신 미러의 Node.js 배포본을 nvm 폴더에 직접 설치합니다: ' + $release.version)
    Install-NodeZip $mirror $release.version
    $node = Get-InstalledNode
  }
  if (-not $node) { Fail ('nvm으로 Node.js ' + $release.version + ' 설치를 확인하지 못했습니다. npm이 없다면 SNC_MIRROR_NVM_NPM에 npm 배포 미러를 지정하세요.') }
}
# Use the installed folder directly; "nvm use" needs administrator rights for its symbolic link.
$env:Path = $node.Path + ';' + $env:Path
$NodeExe = Join-Path $node.Path 'node.exe'

# ---- Python through conda (Miniforge) ----
$condaFile = 'Miniforge3-Windows-x86_64.exe'
$CondaHome = Join-Path $Tools 'conda'
# conda cannot install into a path with spaces or non-ASCII characters.
if ($CondaHome -match '[^A-Za-z0-9_.:\\-]') { $CondaHome = Join-Path $env:LOCALAPPDATA 'SNC-Tools\conda' }
$Python = Join-Path $CondaHome 'python.exe'
if (-not (Test-Path -LiteralPath $Python)) {
  if ($CondaHome -match '[^A-Za-z0-9_.:\\-]') { Fail ('conda 설치 경로에 공백이나 한글이 없어야 합니다: ' + $CondaHome) }
  $source = Resolve-Mirror 'SNC_MIRROR_CONDA' 'https://github.com/conda-forge/miniforge/releases/download/26.9.4-2' 'conda(Miniforge) 설치 파일' { param($v) Test-Source $v 'Miniforge3-Windows-x86_64.exe' }
  $installer = Join-Path $Tools $condaFile
  Get-Source $source $condaFile $installer
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $CondaHome) | Out-Null
  $process = Start-Process -FilePath $installer -Wait -PassThru -ArgumentList @('/InstallationType=JustMe', '/RegisterPython=0', '/AddToPath=0', '/NoRegistry=1', '/NoShortcuts=1', '/S', ('/D=' + $CondaHome))
  Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue
  if ($process.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $Python)) { Fail ('conda 설치가 끝나지 않았습니다 (' + $process.ExitCode + '): ' + $CondaHome) }
}
& $Python -c 'import sys, venv, ensurepip; sys.exit(sys.version_info < (3, 10))'
if ($LASTEXITCODE -ne 0) { Fail ('conda Python 3.10 이상을 확인하지 못했습니다: ' + $Python) }

$env:SNC_PYTHON = $Python
& $NodeExe (Join-Path $Server 'setup-local.mjs') @args
exit $LASTEXITCODE
