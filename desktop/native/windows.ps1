param(
    [ValidateSet('Install','Launch','Uninstall')][string]$Step,
    [string]$Folder,
    [string]$Installer
)
$ErrorActionPreference = 'Stop'
if ($Step -eq 'Install') {
    if (Test-Path -LiteralPath $Folder) { throw 'Directory already exists' }
    $p = Start-Process -FilePath $Installer -ArgumentList "/S /D=$Folder" -Wait -PassThru
    if ($p.ExitCode -ne 0 -or !(Test-Path -LiteralPath "$Folder\Uninstall.exe")) { throw 'Installation failed' }
} elseif ($Step -eq 'Launch') {
    $p = Start-Process -FilePath "$Folder\Sepia.exe" -PassThru
    $limit = [DateTime]::UtcNow.AddSeconds(135)
    do {
        Start-Sleep -Milliseconds 250
        $p.Refresh()
        if ($p.HasExited -or [DateTime]::UtcNow -gt $limit) { throw 'No window' }
    } while ($p.MainWindowHandle -eq 0)
    if (!$p.CloseMainWindow() -or !$p.WaitForExit(30000) -or $p.ExitCode -ne 0) { throw 'Close failed' }
    Start-Sleep -Seconds 2
    $live = Get-Process -Name Sepia,node,guardian,desktop-store,desktop-project -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and $_.Path.StartsWith($Folder + '\', [StringComparison]::OrdinalIgnoreCase) }
    if ($live) { throw 'A child process survived' }
} else {
    $p = Start-Process -FilePath "$Folder\Uninstall.exe" -ArgumentList '/S' -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw 'Uninstall failed' }
}
