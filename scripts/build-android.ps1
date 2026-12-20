param([switch]$SkipAssets)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'release-utils.ps1')
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $taskRoot
if(-not $SkipAssets){& node (Join-Path $PSScriptRoot 'build-lite-assets.mjs');if($LASTEXITCODE -ne 0){throw 'Lite assets failed'}}
$taskPackage=Get-Content -LiteralPath (Join-Path $taskRoot 'lite\release.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$taskVersion=[string]$taskPackage.version
if($taskVersion -notmatch '^(\d+)\.(\d+)\.(\d+)$'){throw 'Use a numeric major.minor.patch version'}
$taskVersionCode=([int]$Matches[1])*1000000+([int]$Matches[2])*1000+[int]$Matches[3]
$taskTools=Join-Path $taskRoot 'artifacts\android-tools'
$taskJdk=(Get-Content -LiteralPath (Join-Path $taskTools 'jdk-path.txt') -Raw).Trim()
$env:JAVA_HOME=$taskJdk
$env:PATH=(Join-Path $taskJdk 'bin')+';'+$env:PATH
$taskBuildTools=Join-Path $taskTools 'sdk\build-tools\35.0.0'
$taskAndroidJar=Join-Path $taskTools 'sdk\platforms\android-35\android.jar'
foreach($taskRequired in @($taskAndroidJar,(Join-Path $taskBuildTools 'aapt2.exe'),(Join-Path $taskJdk 'bin\javac.exe'))){if(-not(Test-Path -LiteralPath $taskRequired)){throw 'Run scripts/setup-android-tools.ps1 first'}}
$taskBuild=Join-Path $taskRoot ('artifacts\android-build\'+$taskVersion+'-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
$taskDist=Join-Path $taskRoot 'dist'
foreach($taskDirectory in @($taskBuild,$taskDist,(Join-Path $taskBuild 'res'),(Join-Path $taskBuild 'res\mipmap-nodpi'),(Join-Path $taskBuild 'assets\web'),(Join-Path $taskBuild 'classes'),(Join-Path $taskBuild 'dex'))){New-Item -ItemType Directory -Path $taskDirectory -Force | Out-Null}
Copy-Item -LiteralPath (Join-Path $taskRoot 'lite\android\res\values') -Destination (Join-Path $taskBuild 'res') -Recurse
Copy-Item -LiteralPath (Join-Path $taskRoot 'public\cover.png') -Destination (Join-Path $taskBuild 'res\mipmap-nodpi\ic_launcher.png')
Get-ChildItem -LiteralPath (Join-Path $taskDist 'lite-web') -Force | Copy-Item -Destination (Join-Path $taskBuild 'assets\web') -Recurse -Force
$taskManifest=(Get-Content -LiteralPath (Join-Path $taskRoot 'lite\android\AndroidManifest.xml') -Raw -Encoding UTF8).Replace('@VERSION_NAME@',$taskVersion).Replace('@VERSION_CODE@',[string]$taskVersionCode)
[IO.File]::WriteAllText((Join-Path $taskBuild 'AndroidManifest.xml'),$taskManifest,(New-Object Text.UTF8Encoding($false)))
& (Join-Path $taskBuildTools 'aapt2.exe') compile --dir (Join-Path $taskBuild 'res') -o (Join-Path $taskBuild 'resources.zip')
if($LASTEXITCODE -ne 0){throw 'Resource compilation failed'}
& (Join-Path $taskBuildTools 'aapt2.exe') link -o (Join-Path $taskBuild 'base.apk') -I $taskAndroidJar --manifest (Join-Path $taskBuild 'AndroidManifest.xml') -R (Join-Path $taskBuild 'resources.zip') --auto-add-overlay
if($LASTEXITCODE -ne 0){throw 'Resource linking failed'}
$taskJavaFiles=@(Get-ChildItem -LiteralPath (Join-Path $taskRoot 'lite\android\src') -Recurse -Filter '*.java' | ForEach-Object {$_.FullName})
& (Join-Path $taskJdk 'bin\javac.exe') -encoding UTF-8 -source 8 -target 8 -bootclasspath ($taskAndroidJar+';'+(Join-Path $taskBuildTools 'core-lambda-stubs.jar')) -d (Join-Path $taskBuild 'classes') @taskJavaFiles
if($LASTEXITCODE -ne 0){throw 'Java compilation failed'}
$taskClassFiles=@(Get-ChildItem -LiteralPath (Join-Path $taskBuild 'classes') -Recurse -Filter '*.class' | ForEach-Object {$_.FullName})
& (Join-Path $taskBuildTools 'd8.bat') --lib $taskAndroidJar --min-api 26 --output (Join-Path $taskBuild 'dex') @taskClassFiles
if($LASTEXITCODE -ne 0){throw 'DEX compilation failed'}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$taskZip=[IO.Compression.ZipFile]::Open((Join-Path $taskBuild 'base.apk'),[IO.Compression.ZipArchiveMode]::Update)
try{
  foreach($taskDex in Get-ChildItem -LiteralPath (Join-Path $taskBuild 'dex') -Filter '*.dex'){[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($taskZip,$taskDex.FullName,$taskDex.Name,[IO.Compression.CompressionLevel]::Optimal) | Out-Null}
  # Android AssetManager requires slash-separated ZIP paths, also on Windows hosts.
  $taskAssets=Join-Path $taskBuild 'assets'
  foreach($taskAsset in Get-ChildItem -LiteralPath $taskAssets -Recurse -File){$taskEntryName='assets/'+$taskAsset.FullName.Substring($taskAssets.Length+1).Replace('\','/');[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($taskZip,$taskAsset.FullName,$taskEntryName,[IO.Compression.CompressionLevel]::Optimal) | Out-Null}
}finally{$taskZip.Dispose()}
& (Join-Path $taskBuildTools 'zipalign.exe') -p -f 4 (Join-Path $taskBuild 'base.apk') (Join-Path $taskBuild 'aligned.apk')
if($LASTEXITCODE -ne 0){throw 'APK alignment failed'}
$taskSigning=Join-Path $taskRoot 'signing'
New-Item -ItemType Directory -Path $taskSigning -Force | Out-Null
$taskKeystore=Join-Path $taskSigning 'shihetan-lite.p12'
$taskPassword=Join-Path $taskSigning 'keystore-password.txt'
if(-not(Test-Path -LiteralPath $taskKeystore)){
  if(-not(Test-Path -LiteralPath $taskPassword)){$taskRandom=New-Object byte[] 32;$taskRng=[Security.Cryptography.RandomNumberGenerator]::Create();try{$taskRng.GetBytes($taskRandom)}finally{$taskRng.Dispose()};[IO.File]::WriteAllText($taskPassword,[Convert]::ToBase64String($taskRandom))}
  & (Join-Path $taskJdk 'bin\keytool.exe') -genkeypair -keystore $taskKeystore -storetype PKCS12 -storepass:file $taskPassword -keypass:file $taskPassword -alias shihetan-lite -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=ShiheTan Lite, OU=Personal App, O=ShiheTan'
  if($LASTEXITCODE -ne 0){throw 'Signing key creation failed'}
}
if(-not(Test-Path -LiteralPath $taskPassword)){throw 'Keep the existing signing password file to create compatible updates'}
$taskApk=Join-Path $taskDist ('shihetan-'+$taskVersion+'.apk')
& (Join-Path $taskBuildTools 'apksigner.bat') sign --ks $taskKeystore --ks-key-alias shihetan-lite --ks-pass ('file:'+$taskPassword) --out $taskApk (Join-Path $taskBuild 'aligned.apk')
if($LASTEXITCODE -ne 0){throw 'APK signing failed'}
$taskVerify=& (Join-Path $taskBuildTools 'apksigner.bat') verify --verbose --print-certs $taskApk
if($LASTEXITCODE -ne 0){throw 'APK signature verification failed'}
$taskVerify | Set-Content -LiteralPath (Join-Path $taskDist 'android-signature-verification.txt') -Encoding UTF8
$taskPayload=[IO.Compression.ZipFile]::OpenRead($taskApk)
try{
  foreach($taskEntry in @('classes.dex','assets/web/index.html','assets/web/app.js','assets/web/rhyme-worker.mjs','assets/web/build-manifest.json','assets/web/lexicon/manifest.json','assets/web/lexicon/zh.json','assets/web/lexicon/en.json','assets/web/lexicon/ja.json','assets/web/licenses/zh.txt','assets/web/licenses/en.txt','assets/web/licenses/ja.txt')){if(-not $taskPayload.GetEntry($taskEntry)){throw ('Missing APK payload: '+$taskEntry)}}
  foreach($taskEntry in $taskPayload.Entries){if($taskEntry.FullName.Contains('\')){throw ('Non-portable APK path: '+$taskEntry.FullName)};if($taskEntry.FullName -match '(?i)(workspace\.json|keystore|\.p12$|\.gguf$|ai-studio\.js$|local-model\.mjs$)'){throw ('Unexpected private/model payload: '+$taskEntry.FullName)}}
}finally{$taskPayload.Dispose()}
$taskBadging=& (Join-Path $taskBuildTools 'aapt2.exe') dump badging $taskApk
if($LASTEXITCODE -ne 0){throw 'APK metadata check failed'}
$taskBadging | Set-Content -LiteralPath (Join-Path $taskDist 'android-package-info.txt') -Encoding UTF8
$taskHash=Get-ShihetanFileSha256 -LiteralPath $taskApk
[pscustomobject]@{version=$taskVersion;versionCode=$taskVersionCode;applicationId='com.shihetan.lite';apk=[IO.Path]::GetFileName($taskApk);bytes=(Get-Item -LiteralPath $taskApk).Length;sha256=$taskHash;builtAt=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $taskDist 'android-release.json') -Encoding UTF8
Write-Output ('APK ready: '+$taskApk)
Write-Output ('SHA256: '+$taskHash)
