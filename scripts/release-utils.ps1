function Get-ShihetanFileSha256 {
  param([Parameter(Mandatory=$true)][string]$LiteralPath)
  # Use .NET directly so Windows PowerShell child processes do not depend on
  # the caller's PowerShell module search path.
  $taskHashStream=[IO.File]::OpenRead([IO.Path]::GetFullPath($LiteralPath))
  $taskHasher=[Security.Cryptography.SHA256]::Create()
  try { return ([BitConverter]::ToString($taskHasher.ComputeHash($taskHashStream))).Replace('-','').ToLowerInvariant() }
  finally { $taskHashStream.Dispose(); $taskHasher.Dispose() }
}
