# ============================================
#  Hope Private installer launcher
#  Works from: irm <this-url> | iex
#
#  Resolves the newest release from GitHub, verifies its SHA-256, then hands
#  off to the signed-off Inno setup. All actual installing (files, shortcut,
#  Defender exclusions, WebView2) is done by that setup exe.
#
#  The version is NOT pinned here: it is read from the release itself, so this
#  file never needs editing when a new version ships.
# ============================================

$OwnerRepo = "muleimm/ASKHOPE-UPDATES"

# Product GUID, matching AppId in hope.iss. Used only to tell a first install
# (wizard shown) from an upgrade (silent).
$AppId = "{9C41B7E2-3D5A-4F6B-8C21-7E4A9D5B6C13}"

# Enable modern TLS on older Windows/PowerShell.
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072 -bor 768 -bor 192
} catch {
    try { [Net.ServicePointManager]::SecurityProtocol = 3072 } catch {}
}

# A blank or bot User-Agent gets 403 from the GitHub API.
$Headers = @{ "User-Agent" = "AskHopePrivateInstallScript"; "Accept" = "application/vnd.github+json" }

try {
    $destDir = Join-Path $env:TEMP "AskHopePrivateInstall"
    New-Item -ItemType Directory -Force -Path $destDir | Out-Null

    # The temp folder is excluded BEFORE the download so Defender cannot
    # interrupt the write. Best-effort: needs admin, and is allowed to fail.
    try {
        $xcmd = "Add-MpPreference -ExclusionPath '$destDir' -ErrorAction SilentlyContinue"
        Start-Process powershell -Verb RunAs -Wait -ArgumentList "-NoProfile","-ExecutionPolicy","Bypass","-Command",$xcmd
    } catch {}

    Write-Host "Checking the latest Hope Private release..."
    $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$OwnerRepo/releases/latest" `
        -Headers $Headers -UseBasicParsing -MaximumRedirection 5

    if (-not $rel -or -not $rel.tag_name) {
        throw "no published release was found"
    }

    # Tags are v1.2.4 but assets are AskHopePrivateSetup-1.2.4.exe (no v).
    $ver = $rel.tag_name.TrimStart("v","V")
    $assetName = "AskHopePrivateSetup-$ver.exe"

    $asset = $null
    foreach ($a in $rel.assets) { if ($a.name -eq $assetName) { $asset = $a; break } }
    if (-not $asset) { throw "release $($rel.tag_name) has no $assetName attached" }

    $dest = Join-Path $destDir $assetName
    if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue }

    Write-Host "Downloading Hope Private $ver installer..."
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $dest `
        -UseBasicParsing -MaximumRedirection 5

    if (-not (Test-Path -LiteralPath $dest)) {
        throw "the installer did not download to $dest"
    }

    # Verify against the digest GitHub publishes for the asset. Skipped (with a
    # warning) only when the release carries no digest, so this never blocks an
    # install that would otherwise work.
    if ($asset.digest -and $asset.digest.StartsWith("sha256:")) {
        $want = $asset.digest.Substring(7).ToLowerInvariant()
        $got = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($got -ne $want) {
            Remove-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue
            throw "the downloaded file did not match its published SHA-256"
        }
        Write-Host "Checksum verified."
    } else {
        Write-Host "No published checksum for this release - skipping verification."
    }

    Write-Host ""
    Write-Host "Starting the Hope Private installer - approve the Windows admin prompt to install."
    Write-Host ""

    # The setup window is also the update window: it shows progress and finishes on a
    # page that stays up, which matters here because setup kills the running Hope Private at
    # the swap and nothing would otherwise report the outcome. /UPDATE marks this as
    # an upgrade so the wizard skips its questions. A first install keeps the full
    # wizard. The test is our own exe on disk, which is what the installer itself uses.
    $firstInstall = -not (Test-Path -LiteralPath (Join-Path $env:ProgramFiles "Hope Private\svchost.exe"))

    # Builds below 1.3.8 have no in-app applier, so the setup has to do the swap and
    # every payload DLL pinned in a running process lands in the boot queue - several
    # failed attempts then block each other on "restart required". Those installs get
    # the close-first path: quit Hope Private, install, then restart once to finish.
    $installedVer = ''
    if (-not $firstInstall) {
        $iv = (Get-Item -LiteralPath (Join-Path $env:ProgramFiles "Hope Private\svchost.exe")).VersionInfo.ProductVersion
        if ($iv) { $installedVer = ($iv -split '\+')[0].Trim() }
    }
    $tooOld = $false
    if ($installedVer) {
        try { $tooOld = ([version]$installedVer) -lt ([version]'1.3.8') } catch { $tooOld = $false }
    }

    $setupArgs = @("/NORESTART", "/NOCANCEL")
    if ($firstInstall) {
        Write-Host "This is a first install - the setup window will open."
        Write-Host "A Hope Private shortcut appears on your Desktop when it finishes."
    } elseif ($tooOld) {
        Write-Host "You are on $installedVer, which cannot update itself. This install is a one-off."
        Write-Host "Close Hope Private first if it is open, then let the setup run."
        Write-Host "Windows will ask for a restart at the end - accept it."
        $setupArgs += "/UPDATE"
    } else {
        Write-Host "Updating the existing install - the setup window will show progress."
        Write-Host "Hope Private closes itself so its files can be replaced."
        $setupArgs += "/UPDATE"
    }

    # Wait for the setup to actually finish, so the messages below are true and
    # the window never just drops back to a bare prompt. The exe elevates itself.
    $proc = Start-Process -FilePath $dest -WorkingDirectory $destDir -ArgumentList $setupArgs -PassThru -Wait
    $code = $proc.ExitCode

    Write-Host ""
    # 0 = done. 9 = done, but a file was still held at the swap so the replace went
    # into the boot queue; the setup page has already asked for the restart.
    if ($code -eq 0 -or $code -eq 9) {
        if ($code -eq 9) {
            Write-Host "Hope Private is updated, but Windows needs a restart to finish replacing its files."
            Write-Host "Restart the PC, then start Hope Private again."
        }
        elseif ($firstInstall) {
            Write-Host "Hope Private installed. Leave the launch box ticked on the last step and it starts straight away."
        } else {
            Write-Host "Hope Private updated. Tick the launch box on the last step, or open it from the Desktop shortcut."
        }
        Write-Host "You can close this window."
    }
    elseif ($code -eq 2 -or $code -eq 5 -or $code -eq -1073741510) {
        Write-Host "Setup was cancelled or the admin prompt was declined - nothing was changed."
    }
    elseif ($code -eq 8) {
        Write-Host "Windows needs a restart before Hope Private can be installed or updated."
        Write-Host "Restart the PC, then run this command again."
    }
    else {
        Write-Host "ERROR: setup failed (code $code)."
        Write-Host "The downloaded installer was kept at $dest"
        Write-Host "You can also download it by hand from https://github.com/$OwnerRepo/releases/latest"
        $keepDest = $true
        exit 1
    }
}
catch {
    Write-Host ""
    Write-Host "ERROR: $($_.Exception.Message)"
    Write-Host "You can also download the installer by hand from https://github.com/$OwnerRepo/releases/latest"
    exit 1
}
finally {
    # Do not leave the ~60 MB exe behind, unless it is needed for a retry.
    if (-not $keepDest -and $dest -and (Test-Path -LiteralPath $dest)) {
        Remove-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue
    }
}
