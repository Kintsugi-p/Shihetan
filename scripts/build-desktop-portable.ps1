$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'release-utils.ps1')
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $root

$pkg = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = [string]$pkg.version
$liteClassical = Join-Path $root 'dist\lite-web\classical'
if (-not (Test-Path -LiteralPath (Join-Path $liteClassical 'manifest.json'))) {
  & node (Join-Path $root 'scripts\build-lite-assets.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'build-lite-assets failed' }
}

$nodeExe = (Get-Command node -ErrorAction Stop).Source
$stageParent = Join-Path $root ('artifacts\desktop-stage-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$app = Join-Path $stageParent ('shihetan-desktop-' + $version)
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Path $app,$dist,(Join-Path $app 'scripts'),(Join-Path $app 'runtime'),(Join-Path $app 'data\dictionaries'),(Join-Path $app 'lite\data\fonts') -Force | Out-Null

# Whitelist copy only: no personal works, signing keys, node_modules or raw TTF/OTF fonts.
Copy-Item -LiteralPath (Join-Path $root 'src') -Destination $app -Recurse
Copy-Item -LiteralPath (Join-Path $root 'public') -Destination $app -Recurse
$aiJs = Join-Path $app 'public\ai-studio.js'
if (Test-Path -LiteralPath $aiJs) { Remove-Item -LiteralPath $aiJs -Force }
Copy-Item -LiteralPath (Join-Path $root 'lite\web') -Destination (Join-Path $app 'lite') -Recurse
Get-ChildItem -LiteralPath (Join-Path $root 'lite\data') -File | Where-Object { $_.Extension -in '.mjs','.json','.txt' } | Copy-Item -Destination (Join-Path $app 'lite\data')
Get-ChildItem -LiteralPath (Join-Path $root 'lite\data\fonts') -File | Where-Object { $_.Extension -in '.woff2','.txt' } | Copy-Item -Destination (Join-Path $app 'lite\data\fonts')
Copy-Item -LiteralPath (Join-Path $root 'scripts\download-dictionaries.mjs') -Destination (Join-Path $app 'scripts')
foreach ($f in @('package.json','LICENSE','THIRD_PARTY_LICENSES.md','README.md','CHANGELOG.md')) {
  Copy-Item -LiteralPath (Join-Path $root $f) -Destination $app
}
Get-ChildItem -LiteralPath (Join-Path $root 'data\dictionaries') -File | Copy-Item -Destination (Join-Path $app 'data\dictionaries')
Copy-Item -LiteralPath $liteClassical -Destination (Join-Path $app 'data') -Recurse
Copy-Item -LiteralPath $nodeExe -Destination (Join-Path $app 'runtime\node.exe')

$ascii = New-Object Text.ASCIIEncoding
$utf8Bom = New-Object Text.UTF8Encoding($true)
[IO.File]::WriteAllText((Join-Path $app '启动诗鹤滩.cmd'), "@echo off`r`npowershell.exe -NoProfile -ExecutionPolicy Bypass -File `"%~dp0Start-Shihetan.ps1`"`r`n", $ascii)
$startPs1 = @"
`$ErrorActionPreference = 'Stop'
`$root = Split-Path -Parent `$MyInvocation.MyCommand.Path
Set-Location -LiteralPath `$root
`$port = 4321
`$url = "http://127.0.0.1:`$port"
try {
  `$null = Invoke-WebRequest -Uri "`$url/api/bootstrap" -TimeoutSec 1 -UseBasicParsing
  Start-Process `$url
  exit 0
} catch {}
`$node = Join-Path `$root 'runtime\node.exe'
if (-not (Test-Path -LiteralPath `$node)) { `$node = (Get-Command node -ErrorAction SilentlyContinue).Source }
if (-not `$node) { Write-Host '未找到运行环境，请确认已完整解压压缩包。'; Read-Host '按回车退出'; exit 1 }
`$env:PORT = "`$port"
`$env:YUYUN_DATA_DIR = Join-Path `$root 'data'
Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -Command Start-Sleep -Milliseconds 1200; Start-Process '`$url'"
Write-Host "诗鹤滩已启动：`$url"
Write-Host '使用期间请保留此窗口，关闭窗口即可退出。'
& `$node (Join-Path `$root 'src\server.mjs')
"@
[IO.File]::WriteAllText((Join-Path $app 'Start-Shihetan.ps1'), $startPs1, $utf8Bom)
$readmeTxt = @"
诗鹤滩 Windows 绿色免安装版 v$version

使用方法：
1. 请先将压缩包完整解压到一个普通文件夹（不要直接在压缩软件里双击运行）。
2. 双击「启动诗鹤滩.cmd」，浏览器会自动打开 http://127.0.0.1:4321 。
3. 无需安装 Node.js 或任何依赖；使用期间请保留黑色命令行窗口，关闭窗口即退出。

数据与备份：
- 你的作品、配图、自定义字体与伴奏都保存在本文件夹的 data 目录中。
- 点击右上角「词典与备份」可导出 / 导入完整备份 JSON，与手机版手动互导。
- 升级新版前建议先导出一份完整备份，或保留原 data 目录。
"@
[IO.File]::WriteAllText((Join-Path $app '使用说明.txt'), $readmeTxt, $utf8Bom)

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = Join-Path $dist ('shihetan-desktop-' + $version + '-win-x64.zip')
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
[IO.Compression.ZipFile]::CreateFromDirectory($stageParent, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)

$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
  foreach ($entry in $archive.Entries) {
    if ($entry.FullName -match '(?i)(workspace\.json|\.p12$|keystore|signing/|ai-studio\.js$)') {
      throw ('Forbidden file inside desktop archive: ' + $entry.FullName)
    }
  }
} finally { $archive.Dispose() }

Remove-Item -LiteralPath $stageParent -Recurse -Force
$hash = Get-ShihetanFileSha256 -LiteralPath $zip
$bytes = (Get-Item -LiteralPath $zip).Length
Write-Output ("Desktop portable ready: $zip")
Write-Output ("Bytes: $bytes ($([math]::Round($bytes/1MB,2)) MB)")
Write-Output ("SHA256: $hash")
