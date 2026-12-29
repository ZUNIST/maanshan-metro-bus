param(
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RepoApi  = 'https://api.github.com/repos/ZUNIST/maanshan-metro-bus/releases/latest'
$RepoDir  = 'C:\Users\zuni\.gemini\antigravity\scratch\maanshan-metro-bus'
$AppDir   = Join-Path $env:LOCALAPPDATA 'CityAndMetroApp'
$AppHtml  = Join-Path $AppDir 'city-and-metro-app.html'
$VerFile  = Join-Path $AppDir 'version.txt'
$LogFile  = Join-Path $AppDir 'launcher.log'

if (-not (Test-Path $AppDir)) {
  New-Item -ItemType Directory -Path $AppDir -Force | Out-Null
}

function Write-Log([string]$msg) {
  $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  Add-Content -Path $LogFile -Value "[$ts] $msg" -Encoding UTF8
}

function Parse-Ver([string]$s) {
  if ([string]::IsNullOrWhiteSpace($s)) { return 0 }
  if ($s -match 'v?(\d+)\.(\d+)') {
    return ([int]$Matches[1]) * 1000 + ([int]$Matches[2])
  }
  return 0
}

function Get-VerText([string]$s) {
  if ($s -match 'v?(\d+\.\d+)') { return $Matches[1] }
  return ''
}

$curVerText = if (Test-Path $VerFile) { (Get-Content $VerFile -Raw -Encoding UTF8).Trim() } else { '' }
$curVer = Parse-Ver $curVerText
$hasLocalApp = Test-Path $AppHtml

# 1. Scan local repo single-file HTML builds
$localFile = $null
$localVer = 0
$localVerText = ''
if (Test-Path $RepoDir) {
  $cands = Get-ChildItem -Path $RepoDir -Filter '*-单文件版.html' -File -ErrorAction SilentlyContinue
  foreach ($f in $cands) {
    $v = Parse-Ver $f.Name
    if ($v -gt $localVer -or ($v -eq $localVer -and (-not $localFile -or $f.LastWriteTimeUtc -gt $localFile.LastWriteTimeUtc))) {
      $localFile = $f
      $localVer = $v
      $localVerText = Get-VerText $f.Name
    }
  }
}

# 2. Query GitHub Releases latest API (6s timeout)
$remoteVer = 0
$remoteVerText = ''
$remoteUrl = ''
$remoteTag = ''
try {
  $req = [System.Net.HttpWebRequest]::Create($RepoApi)
  $req.UserAgent = 'CityAndMetroAppLauncher/1.0'
  $req.Accept = 'application/vnd.github+json'
  $req.Timeout = 6000
  $req.ReadWriteTimeout = 6000
  $resp = $req.GetResponse()
  try {
    $sr = New-Object System.IO.StreamReader($resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
    $json = $sr.ReadToEnd()
    $sr.Close()
  } finally {
    $resp.Close()
  }
  $rel = $json | ConvertFrom-Json
  $remoteTag = [string]$rel.tag_name
  $remoteVer = Parse-Ver $remoteTag
  $remoteVerText = Get-VerText $remoteTag
  foreach ($a in $rel.assets) {
    if ($a.name -like '*.html' -and $a.browser_download_url) {
      $remoteUrl = [string]$a.browser_download_url
      break
    }
  }
} catch {
  Write-Log "Check remote release failed: $($_.Exception.Message)"
}

if ($CheckOnly) {
  [PSCustomObject]@{
    AppDir       = $AppDir
    AppExists    = $hasLocalApp
    InstalledVer = $curVerText
    LocalRepoVer = $localVerText
    RemoteTag    = $remoteTag
    RemoteVer    = $remoteVerText
    HasRemoteUrl = [bool]$remoteUrl
  } | ConvertTo-Json -Compress
  exit 0
}

# 3. Download remote update if newer than both installed & local build
$maxLocal = [Math]::Max($curVer, $localVer)
$updated = $false
if ($remoteUrl -and ($remoteVer -gt $maxLocal -or (-not $hasLocalApp -and -not $localFile))) {
  Write-Log "Downloading remote update $remoteTag from $remoteUrl"
  $tmp = "$AppHtml.tmp"
  try {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    [System.Windows.Forms.Application]::EnableVisualStyles()

    $form = New-Object System.Windows.Forms.Form
    $form.Text = '城市与地铁 App - 自动更新'
    $form.Size = New-Object System.Drawing.Size(420, 155)
    $form.StartPosition = 'CenterScreen'
    $form.FormBorderStyle = 'FixedDialog'
    $form.MaximizeBox = $false
    $form.MinimizeBox = $false
    $form.TopMost = $true

    $label = New-Object System.Windows.Forms.Label
    $label.Location = New-Object System.Drawing.Point(18, 18)
    $label.Size = New-Object System.Drawing.Size(375, 24)
    $label.Text = "发现新版本 $remoteTag，正在自动下载更新..."
    $form.Controls.Add($label)

    $bar = New-Object System.Windows.Forms.ProgressBar
    $bar.Location = New-Object System.Drawing.Point(18, 50)
    $bar.Size = New-Object System.Drawing.Size(370, 22)
    $bar.Minimum = 0
    $bar.Maximum = 100
    $form.Controls.Add($bar)

    $status = New-Object System.Windows.Forms.Label
    $status.Location = New-Object System.Drawing.Point(18, 82)
    $status.Size = New-Object System.Drawing.Size(375, 22)
    $status.Text = '准备连接 GitHub...'
    $form.Controls.Add($status)

    $wc = New-Object System.Net.WebClient
    $wc.Headers.Add('User-Agent', 'CityAndMetroAppLauncher/1.0')
    $script:dlDone = $false
    $script:dlErr = $null

    $progSub = Register-ObjectEvent -InputObject $wc -EventName DownloadProgressChanged -Action {
      $p = $EventArgs.ProgressPercentage
      $rMB = [Math]::Round($EventArgs.BytesReceived / 1MB, 1)
      $tMB = if ($EventArgs.TotalBytesToReceive -gt 0) { [Math]::Round($EventArgs.TotalBytesToReceive / 1MB, 1) } else { 0 }
      $bar.Value = [Math]::Min(100, [Math]::Max(0, $p))
      $status.Text = if ($tMB -gt 0) { "已下载 $rMB MB / $tMB MB ($p%)" } else { "已下载 $rMB MB" }
    }
    $doneSub = Register-ObjectEvent -InputObject $wc -EventName DownloadFileCompleted -Action {
      $script:dlErr = $EventArgs.Error
      $script:dlDone = $true
    }

    $form.Show()
    [System.Windows.Forms.Application]::DoEvents()
    $wc.DownloadFileAsync([Uri]$remoteUrl, $tmp)
    while (-not $script:dlDone) {
      [System.Windows.Forms.Application]::DoEvents()
      Start-Sleep -Milliseconds 60
    }
    Unregister-Event -SourceIdentifier $progSub.Name -ErrorAction SilentlyContinue
    Unregister-Event -SourceIdentifier $doneSub.Name -ErrorAction SilentlyContinue
    $wc.Dispose()
    $form.Close()
    $form.Dispose()

    if ($script:dlErr) { throw $script:dlErr }
    $info = Get-Item $tmp -ErrorAction Stop
    if ($info.Length -lt 10MB) { throw "Downloaded file too small: $($info.Length) bytes" }
    Move-Item -Path $tmp -Destination $AppHtml -Force
    Set-Content -Path $VerFile -Value $remoteVerText -Encoding UTF8 -NoNewline
    $hasLocalApp = $true
    $curVer = $remoteVer
    $curVerText = $remoteVerText
    $updated = $true
    Write-Log "Updated from remote to v$remoteVerText ($($info.Length) bytes)"
  } catch {
    Write-Log "Remote update failed: $($_.Exception.Message)"
    if (Test-Path $tmp) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
  }
}

# 4. Sync newer local repo build into fixed app path
if (-not $updated -and $localFile) {
  $needCopy = (-not $hasLocalApp) -or ($localVer -gt $curVer) -or (($localVer -eq $curVer) -and ($localFile.LastWriteTimeUtc -gt (Get-Item $AppHtml).LastWriteTimeUtc))
  if ($needCopy) {
    try {
      Copy-Item -Path $localFile.FullName -Destination $AppHtml -Force
      if ($localVerText) {
        Set-Content -Path $VerFile -Value $localVerText -Encoding UTF8 -NoNewline
      }
      $hasLocalApp = $true
      $curVer = $localVer
      $curVerText = $localVerText
      Write-Log "Synced local build $($localFile.Name) (v$localVerText)"
    } catch {
      Write-Log "Local sync failed: $($_.Exception.Message)"
    }
  }
}

if (-not (Test-Path $AppHtml)) {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show(
    "未找到本地缓存版本，且无法连接 GitHub 下载最新版本。请检查网络后重试。",
    "城市与地铁 App",
    [System.Windows.Forms.MessageBoxButtons]::OK,
    [System.Windows.Forms.MessageBoxIcon]::Warning
  ) | Out-Null
  exit 1
}

# 5. Launch in standalone Edge/Chrome App window (same fixed file URI preserves saves across updates)
$uri = ([System.Uri]$AppHtml).AbsoluteUri
$browsers = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$exe = $browsers | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if ($exe) {
  Write-Log "Launching v$curVerText via $exe"
  Start-Process -FilePath $exe -ArgumentList @("--app=$uri", "--window-size=1440,900")
} else {
  Write-Log "Launching v$curVerText via default browser"
  Start-Process -FilePath $AppHtml
}
