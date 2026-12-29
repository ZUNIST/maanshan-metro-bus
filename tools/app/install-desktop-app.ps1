$ErrorActionPreference = 'Stop'

$RepoDir = 'C:\Users\zuni\.gemini\antigravity\scratch\maanshan-metro-bus'
$AppDir  = Join-Path $env:LOCALAPPDATA 'CityAndMetroApp'
$AppHtml = Join-Path $AppDir 'city-and-metro-app.html'
$VerFile = Join-Path $AppDir 'version.txt'
$IcoPath = Join-Path $AppDir 'app.ico'
$PngPath = Join-Path $RepoDir 'city-and-metro-bus\img\favicon.png'
$VbsPath = Join-Path $RepoDir 'tools\app\launch-app.vbs'
$WorkDir = Join-Path $RepoDir 'tools\app'

if (-not (Test-Path $AppDir)) {
  New-Item -ItemType Directory -Path $AppDir -Force | Out-Null
}

# 1. Build standard Windows .ico from PNG (PNG-in-ICO container)
if (Test-Path $PngPath) {
  $pngBytes = [System.IO.File]::ReadAllBytes($PngPath)
  $ms = New-Object System.IO.MemoryStream
  $bw = New-Object System.IO.BinaryWriter($ms)
  # ICONDIR (6 bytes): reserved=0, type=1(icon), count=1
  $bw.Write([uint16]0)
  $bw.Write([uint16]1)
  $bw.Write([uint16]1)
  # ICONDIRENTRY (16 bytes): width/height=0 (256px/PNG auto), colorCount=0, reserved=0, planes=1, bitCount=32
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([uint16]1)
  $bw.Write([uint16]32)
  $bw.Write([uint32]$pngBytes.Length)
  $bw.Write([uint32]22)
  $bw.Write($pngBytes)
  $bw.Flush()
  [System.IO.File]::WriteAllBytes($IcoPath, $ms.ToArray())
  $bw.Dispose()
  $ms.Dispose()
  Write-Host "ICO_OK=$IcoPath"
}

# 2. Pre-seed latest local single-file HTML so first launch opens immediately
$best = $null
$bestVer = 0
$bestVerText = ''
foreach ($f in (Get-ChildItem -Path $RepoDir -Filter '*-单文件版.html' -File -ErrorAction SilentlyContinue)) {
  $v = 0
  $vt = ''
  if ($f.Name -match 'v?(\d+)\.(\d+)') {
    $v = ([int]$Matches[1]) * 1000 + ([int]$Matches[2])
    $vt = "$($Matches[1]).$($Matches[2])"
  }
  if ($v -gt $bestVer -or ($v -eq $bestVer -and (-not $best -or $f.LastWriteTimeUtc -gt $best.LastWriteTimeUtc))) {
    $best = $f
    $bestVer = $v
    $bestVerText = $vt
  }
}
if ($best) {
  Copy-Item -Path $best.FullName -Destination $AppHtml -Force
  if ($bestVerText) {
    Set-Content -Path $VerFile -Value $bestVerText -Encoding UTF8 -NoNewline
  }
  Write-Host "SEED_OK=$($best.Name) -> $AppHtml (v$bestVerText)"
}

# 3. Create Desktop shortcut "城市与地铁 App.lnk"
$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop '城市与地铁 App.lnk'
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($lnkPath)
$sc.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$sc.Arguments = "//B `"$VbsPath`""
$sc.WorkingDirectory = $WorkDir
if (Test-Path $IcoPath) {
  $sc.IconLocation = "$IcoPath,0"
}
$sc.Description = '城市与地铁 App（自动检查并更新至最新版本）'
$sc.Save()
Write-Host "SHORTCUT_OK=$lnkPath"
