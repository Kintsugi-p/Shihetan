param([string]$ToolsDirectory = (Join-Path $PSScriptRoot '..\artifacts\android-tools'))
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$toolsRoot = [IO.Path]::GetFullPath($ToolsDirectory)
New-Item -ItemType Directory -Path $toolsRoot -Force | Out-Null
function Fetch-VerifiedZip([string]$Url,[string]$Name,[string]$Hash,[string]$Algorithm) {
  $archive = Join-Path $toolsRoot $Name
  if (-not (Test-Path -LiteralPath $archive)) {
    Write-Host ('Downloading ' + $Name)
    Invoke-WebRequest -Uri $Url -OutFile ($archive + '.part') -TimeoutSec 600
    Move-Item -LiteralPath ($archive + '.part') -Destination $archive
  }
  if ($Hash -and (Get-FileHash -LiteralPath $archive -Algorithm $Algorithm).Hash -ne $Hash) { throw ('Checksum mismatch: ' + $Name) }
  return $archive
}
$jdkMarker = Join-Path $toolsRoot 'jdk-path.txt'
if (-not (Test-Path -LiteralPath $jdkMarker)) {
  $jdkAssets = Invoke-RestMethod -Uri 'https://api.adoptium.net/v3/assets/latest/17/hotspot?architecture=x64&image_type=jdk&os=windows&vendor=eclipse' -TimeoutSec 60
  $jdkPackage = $jdkAssets[0].binary.package
  $jdkZip = Fetch-VerifiedZip $jdkPackage.link 'jdk17-windows.zip' $jdkPackage.checksum 'SHA256'
  $jdkDirectory = Join-Path $toolsRoot 'jdk'
  New-Item -ItemType Directory -Path $jdkDirectory -Force | Out-Null
  Expand-Archive -LiteralPath $jdkZip -DestinationPath $jdkDirectory -Force
  $jdkHome = (Get-ChildItem -LiteralPath $jdkDirectory -Directory | Select-Object -First 1).FullName
  [IO.File]::WriteAllText($jdkMarker,$jdkHome)
  Write-Output ('JDK ready: ' + $jdkAssets[0].version.openjdk_version)
}
$repositoryPath = Join-Path $toolsRoot 'repository2-1.xml'
if (-not (Test-Path -LiteralPath $repositoryPath)) { Invoke-WebRequest -Uri 'https://dl.google.com/android/repository/repository2-1.xml' -OutFile $repositoryPath -TimeoutSec 90 }
[xml]$repository = Get-Content -LiteralPath $repositoryPath -Raw
$packages = @(
  @{Path='build-tools;35.0.0';Target='build-tools\35.0.0'},
  @{Path='platforms;android-35';Target='platforms\android-35'},
  @{Path='platform-tools';Target='platform-tools'}
)
foreach ($package in $packages) {
  $destination = Join-Path $toolsRoot ('sdk\' + $package.Target)
  if (Test-Path -LiteralPath (Join-Path $destination 'source.properties')) { continue }
  $remote = $repository.SelectSingleNode("//*[local-name()='remotePackage' and @path='" + $package.Path + "']")
  if (-not $remote) { throw ('SDK package missing: ' + $package.Path) }
  $archive = $remote.archives.archive | Where-Object { -not $_.'host-os' -or $_.'host-os' -eq 'windows' } | Select-Object -First 1
  $relativeUrl = [string]$archive.complete.url
  $algorithm = if ($archive.complete.checksum.type) { [string]$archive.complete.checksum.type } else { 'SHA1' }
  $expectedHash = [string]$archive.complete.checksum.'#text'
  $zip = Fetch-VerifiedZip ('https://dl.google.com/android/repository/' + $relativeUrl) $relativeUrl $expectedHash $algorithm.Replace('-','')
  $extract = Join-Path $toolsRoot ('unpack-' + $package.Path.Replace(';','-'))
  New-Item -ItemType Directory -Path $extract -Force | Out-Null
  Expand-Archive -LiteralPath $zip -DestinationPath $extract -Force
  $source = Get-ChildItem -LiteralPath $extract -Directory | Select-Object -First 1
  if (-not $source) { throw ('No directory in SDK package: ' + $package.Path) }
  New-Item -ItemType Directory -Path $destination -Force | Out-Null
  Get-ChildItem -LiteralPath $source.FullName -Force | Copy-Item -Destination $destination -Recurse -Force
  [IO.File]::WriteAllText((Join-Path $destination 'package-source.xml'),$remote.OuterXml)
  Write-Output ('SDK ready: ' + $package.Path)
}
Write-Output ('Android toolchain ready in ' + $toolsRoot)
