<#
.SYNOPSIS
  Installs the MuonHub agent on Windows x64 (spec 0104 FR5).

.DESCRIPTION
  Downloads Node.js 24 (win-x64 zip) and refuses it unless its SHA-256 matches the SHASUMS256.txt
  published by nodejs.org; installs the agent bundle (checked against -BundleSha256 when given);
  creates %ProgramData%\MuonHub readable only by SYSTEM, Administrators and the service account
  (LOCAL SERVICE); writes the configuration from the example when there is none; and registers a
  scheduled task that starts the agent at boot as LOCAL SERVICE and restarts it when it stops.

  Run once from an administrator PowerShell (the script is not signed):
    powershell -ExecutionPolicy Bypass -File .\install.ps1 -Bundle .\agent-bundle.tar.gz `
      -Serial usb-serial:<number from "muonhub-agent ports">
  -DryRun prints every step and changes nothing (no administrator needed).

.NOTES
  Accounts are named by their well-known SIDs, so the script works on any Windows language.
#>
[CmdletBinding()]
param(
  [string]$Bundle,
  [string]$BundleSha256,
  [string]$NodeVersion,
  [string]$Serial,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Prefix = Join-Path $env:ProgramFiles "MuonHub"
$Data = Join-Path $env:ProgramData "MuonHub"
$Config = Join-Path $Data "agent.json"
$TaskName = "MuonHub agent"
$Base = "https://nodejs.org/dist"
# Well-known SIDs: SYSTEM, Administrators, LOCAL SERVICE.
$SidSystem = "S-1-5-18"
$SidAdmins = "S-1-5-32-544"
$SidLocalService = "S-1-5-19"

function Die([string]$Message) {
  [Console]::Error.WriteLine("install: $Message")
  exit 1
}

function Step([string]$What, [scriptblock]$Action) {
  if ($DryRun) {
    Write-Output "dry run: $What"
    return
  }
  Write-Output "install: $What"
  & $Action
}

# Any user of the machine may create folders in ProgramData. One made beforehand by somebody else
# would keep that person's rights and settings, so only what an administrator owns is accepted.
function Assert-Trusted([string]$Path) {
  $item = Get-Item -LiteralPath $Path -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    Die "$Path is a link to another place; remove it and run again"
  }
  $owner = (Get-Acl -LiteralPath $Path).GetOwner([Security.Principal.SecurityIdentifier]).Value
  if ($owner -ne $SidSystem -and $owner -ne $SidAdmins) {
    Die "$Path belongs to another account ($owner): look at what it holds, move it away and run again"
  }
}

# --- checks --------------------------------------------------------------------------------------
if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") { Die "this installer is for Windows x64; got $env:PROCESSOR_ARCHITECTURE" }
$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $DryRun -and -not $IsAdmin) { Die "run from an administrator PowerShell (or add -DryRun)" }
if ($Serial -and $Serial -notmatch '^(usb-serial:[A-Za-z0-9._-]{1,64}|COM[0-9]{1,3})$') {
  Die "-Serial must be usb-serial:<serial number> (see 'muonhub-agent ports') or COM<n>; got '$Serial'"
}
if ($Serial -match '^COM') {
  Write-Warning "a COM number changes when the detector is plugged elsewhere: prefer usb-serial:<serial number>"
}
if ($BundleSha256 -and $BundleSha256 -notmatch '^[0-9a-fA-F]{64}$') { Die "-BundleSha256 must be 64 hex digits" }
if (-not $DryRun -and (-not $Bundle -or -not (Test-Path -LiteralPath $Bundle -PathType Leaf))) {
  Die "-Bundle <agent tarball> is required (see docs/operations/AGENT.md)"
}
if (-not (Get-Command tar.exe -ErrorAction SilentlyContinue)) { Die "tar.exe is required (Windows 10 1803 or later)" }
if ($NodeVersion -and $NodeVersion -notmatch '^24\.[0-9]+\.[0-9]+$') { Die "-NodeVersion must be 24.x.y" }

if (Test-Path -LiteralPath $Data) { Assert-Trusted $Data }

$Tmp = Join-Path ([IO.Path]::GetTempPath()) ("muonhub-install-" + [Guid]::NewGuid().ToString("N"))

try {
  # --- Node.js runtime, checksum verified -------------------------------------------------------
  Step "download Node.js 24 (win-x64) and check it against nodejs.org's SHASUMS256.txt" {
    New-Item -ItemType Directory -Path $Tmp | Out-Null
    if (-not $NodeVersion) {
      $latest = (Invoke-WebRequest -UseBasicParsing "$Base/latest-v24.x/SHASUMS256.txt").Content
      $m = [regex]::Match($latest, 'node-v(24\.[0-9]+\.[0-9]+)-win-x64\.zip')
      if (-not $m.Success) { Die "could not determine the latest Node 24 version" }
      $script:NodeVersion = $m.Groups[1].Value
    }
    $zip = "node-v$script:NodeVersion-win-x64.zip"
    Invoke-WebRequest -UseBasicParsing "$Base/v$script:NodeVersion/$zip" -OutFile (Join-Path $Tmp $zip)
    $sums = (Invoke-WebRequest -UseBasicParsing "$Base/v$script:NodeVersion/SHASUMS256.txt").Content
    $line = ($sums -split "`n") | Where-Object { $_ -match "\s$([regex]::Escape($zip))\s*$" } | Select-Object -First 1
    if (-not $line) { Die "$zip is not listed in SHASUMS256.txt" }
    $expected = ($line -split '\s+')[0].ToLowerInvariant()
    $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $Tmp $zip)).Hash.ToLowerInvariant()
    if ($actual -ne $expected) { Die "SHA-256 of $zip does not match SHASUMS256.txt; refusing to install" }
    Write-Output "install: Node.js v$script:NodeVersion verified (SHA-256; GPG is not checked on Windows)"
    New-Item -ItemType Directory -Force -Path $Prefix | Out-Null
    Expand-Archive -LiteralPath (Join-Path $Tmp $zip) -DestinationPath $Prefix -Force
    $nodeDir = Join-Path $Prefix "node"
    if (Test-Path -LiteralPath $nodeDir) { Remove-Item -LiteralPath $nodeDir -Recurse -Force }
    Move-Item -LiteralPath (Join-Path $Prefix "node-v$script:NodeVersion-win-x64") -Destination $nodeDir
    & (Join-Path $nodeDir "node.exe") --version
  }

  # --- agent bundle ------------------------------------------------------------------------------
  Step "install the agent bundle into $Prefix\agent" {
    if ($BundleSha256) {
      $h = (Get-FileHash -Algorithm SHA256 -LiteralPath $Bundle).Hash
      if ($h -ne $BundleSha256.ToUpperInvariant()) { Die "SHA-256 of the agent bundle does not match -BundleSha256" }
    }
    $new = Join-Path $Prefix "agent.new"
    if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $new -Recurse -Force }
    New-Item -ItemType Directory -Path $new | Out-Null
    tar.exe -xzf $Bundle -C $new --strip-components=1
    if ($LASTEXITCODE -ne 0) { Die "could not extract the agent bundle" }
    if (-not (Test-Path -LiteralPath (Join-Path $new "dist\cli.js"))) { Die "the bundle has no dist\cli.js" }
    $old = Join-Path $Prefix "agent.old"
    $cur = Join-Path $Prefix "agent"
    if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
    if (Test-Path -LiteralPath $cur) { Move-Item -LiteralPath $cur -Destination $old }
    Move-Item -LiteralPath $new -Destination $cur
  }

  # --- data directory, readable only by SYSTEM, Administrators and the service ------------------
  Step "create $Data (inheritance removed; SYSTEM and Administrators full; LOCAL SERVICE reads it and modifies only state)" {
    New-Item -ItemType Directory -Force -Path $Data | Out-Null
    icacls.exe $Data /inheritance:r /grant:r "*${SidSystem}:(OI)(CI)F" "*${SidAdmins}:(OI)(CI)F" "*${SidLocalService}:(OI)(CI)RX" | Out-Null
    if ($LASTEXITCODE -ne 0) { Die "icacls failed on $Data" }
    Assert-Trusted $Data
    # Closed now: what was already inside cannot be changed any more, so it is checked here.
    foreach ($child in Get-ChildItem -LiteralPath $Data -Force) {
      Assert-Trusted $child.FullName
      icacls.exe $child.FullName /reset /T /C /Q | Out-Null
      if ($LASTEXITCODE -ne 0) { Die "icacls failed on $($child.FullName)" }
    }
    $state = Join-Path $Data "state"
    New-Item -ItemType Directory -Force -Path $state | Out-Null
    icacls.exe $state /grant:r "*${SidLocalService}:(OI)(CI)M" | Out-Null
    if ($LASTEXITCODE -ne 0) { Die "icacls failed on $state" }
  }

  # --- configuration -----------------------------------------------------------------------------
  Step "write $Config from the example (only if it does not exist)" {
    if (-not (Test-Path -LiteralPath $Config)) {
      $text = Get-Content -Raw -LiteralPath (Join-Path $Here "..\agent.example.json")
      $device = if ($Serial) { $Serial } else { "usb-serial:REPLACE-WITH-YOUR-DEVICE" }
      $text = $text.Replace("/dev/serial/by-id/REPLACE-WITH-YOUR-DEVICE", $device)
      [IO.File]::WriteAllText($Config, $text, (New-Object Text.UTF8Encoding $false))
      Write-Output "install: wrote $Config - edit the device and the Firebase settings"
    }
  }

  # --- command -----------------------------------------------------------------------------------
  Step "write the muonhub-agent command into $Prefix\bin and add it to the system PATH" {
    $bin = Join-Path $Prefix "bin"
    New-Item -ItemType Directory -Force -Path $bin | Out-Null
    $cmd = "@echo off`r`n`"%ProgramFiles%\MuonHub\node\node.exe`" `"%ProgramFiles%\MuonHub\agent\dist\cli.js`" %*`r`n"
    [IO.File]::WriteAllText((Join-Path $bin "muonhub-agent.cmd"), $cmd, (New-Object Text.ASCIIEncoding))
    $path = [Environment]::GetEnvironmentVariable("Path", "Machine")
    if (($path -split ';') -notcontains $bin) {
      [Environment]::SetEnvironmentVariable("Path", "$path;$bin", "Machine")
    }
  }

  # --- scheduled task: at boot, as LOCAL SERVICE, restarted on failure ---------------------------
  Step "register the scheduled task '$TaskName' (at startup, LOCAL SERVICE, restart every minute on failure)" {
    $account = ([Security.Principal.SecurityIdentifier]$SidLocalService).Translate([Security.Principal.NTAccount]).Value
    $node = Join-Path $Prefix "node\node.exe"
    $cli = Join-Path $Prefix "agent\dist\cli.js"
    $action = New-ScheduledTaskAction -Execute $node -Argument "`"$cli`" run --config `"$Config`"" -WorkingDirectory $Data
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $principal = New-ScheduledTaskPrincipal -UserId $account -LogonType ServiceAccount -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
      -StartWhenAvailable -RestartCount 9999 -RestartInterval (New-TimeSpan -Minutes 1) `
      -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal `
      -Settings $settings -Force | Out-Null
  }

  Step "start the agent unless the configuration still has REPLACE placeholders" {
    if (Select-String -LiteralPath $Config -Pattern "REPLACE" -Quiet) {
      Write-Output "install: the configuration still has REPLACE placeholders; the task is registered but NOT started."
      Write-Output "         edit $Config, then: Start-ScheduledTask -TaskName '$TaskName'"
    } else {
      Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
      Start-ScheduledTask -TaskName $TaskName
      Write-Output "install: started. Check (new administrator terminal): muonhub-agent status"
    }
  }
  Write-Output "install: panel address (administrator terminal): muonhub-agent panel-url"
} finally {
  if (Test-Path -LiteralPath $Tmp) { Remove-Item -LiteralPath $Tmp -Recurse -Force }
}
