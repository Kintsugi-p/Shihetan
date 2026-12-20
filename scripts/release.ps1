param([switch]$SkipTests)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'release-utils.ps1')
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $taskRoot
if(-not $SkipTests){& node (Join-Path $PSScriptRoot 'test.mjs');if($LASTEXITCODE -ne 0){throw 'Tests failed; no release generated'}}
& node (Join-Path $PSScriptRoot 'build-lite-assets.mjs')
if($LASTEXITCODE -ne 0){throw 'Lite build failed'}
& (Join-Path $PSScriptRoot 'build-android.ps1') -SkipAssets
if($LASTEXITCODE -ne 0){throw 'Android build failed'}
$taskPackage=Get-Content -LiteralPath (Join-Path $taskRoot 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$taskStage=Join-Path $taskRoot ('artifacts\release-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
$taskApp=Join-Path $taskStage 'shihetan-desktop'
New-Item -ItemType Directory -Path (Join-Path $taskApp 'data\dictionaries') -Force | Out-Null
# Explicit source allowlist: private works, model files and signing keys stay outside releases.
foreach($taskFolder in @('src','public','scripts','lite','test','docs')){Copy-Item -LiteralPath (Join-Path $taskRoot $taskFolder) -Destination $taskApp -Recurse}
foreach($taskFile in @('package.json','package-lock.json','README.md','LICENSE','THIRD_PARTY_LICENSES.md','CHANGELOG.md','Start-Yuyun.ps1')){if(Test-Path -LiteralPath (Join-Path $taskRoot $taskFile)){Copy-Item -LiteralPath (Join-Path $taskRoot $taskFile) -Destination $taskApp}}
Get-ChildItem -LiteralPath $taskRoot -Filter '*.cmd' -File | Copy-Item -Destination $taskApp
foreach($taskFile in @('manifest.json','cedict.txt.gz','cmudict.dict','jmdict.xml.gz','zh-license.txt','en-license.txt','ja-license.txt')){Copy-Item -LiteralPath (Join-Path $taskRoot ('data\dictionaries\'+$taskFile)) -Destination (Join-Path $taskApp 'data\dictionaries')}
foreach($taskFile in @('english-extra.json','english-wordnet-license.txt','english-wordnet-wndb-license.txt','chinese-extra.json','jieba-license.txt')){if(Test-Path -LiteralPath (Join-Path $taskRoot ('data\dictionaries\'+$taskFile))){Copy-Item -LiteralPath (Join-Path $taskRoot ('data\dictionaries\'+$taskFile)) -Destination (Join-Path $taskApp 'data\dictionaries')}}
Copy-Item -LiteralPath (Join-Path $taskRoot 'data\classical') -Destination (Join-Path $taskApp 'data') -Recurse
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$taskZip=Join-Path $taskRoot ('dist\shihetan-desktop-'+$taskPackage.version+'.zip')
if(Test-Path -LiteralPath $taskZip){Remove-Item -LiteralPath $taskZip}
[IO.Compression.ZipFile]::CreateFromDirectory($taskStage,$taskZip,[IO.Compression.CompressionLevel]::Optimal,$false)
$taskAndroid=Get-Content -LiteralPath (Join-Path $taskRoot 'dist\android-release.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$taskManifest=[pscustomobject]@{version=$taskPackage.version;builtAt=[DateTime]::UtcNow.ToString('o');dataSchema=1;cloudSync=$false;desktop=[pscustomobject]@{file=[IO.Path]::GetFileName($taskZip);bytes=(Get-Item -LiteralPath $taskZip).Length;sha256=(Get-ShihetanFileSha256 -LiteralPath $taskZip);ai=$false};android=$taskAndroid}
$taskManifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $taskRoot 'dist\release-manifest.json') -Encoding UTF8
Write-Output ('Desktop ready: '+$taskZip)
Write-Output ('Desktop '+$taskPackage.version+' / Android '+$taskAndroid.version)
