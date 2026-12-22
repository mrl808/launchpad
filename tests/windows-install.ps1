# Próba na Windowsie (GitHub Actions): instalacja, ikona, uruchomienie, wpis na liście aplikacji i odinstalowanie.
$ErrorActionPreference = 'Stop'
function Entry { Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -eq 'Launchpad Studio' } }
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$dir = Join-Path $env:RUNNER_TEMP 'Launchpad Studio'
Start-Process "release\Launchpad-Studio-Setup-$version.exe" -ArgumentList "/S /D=$dir" -Wait
$e = Entry
if (-not $e) { throw 'Brak programu na liście aplikacji' }
"Lista aplikacji: $($e.DisplayName) $($e.DisplayVersion), $($e.Publisher), ikona $($e.DisplayIcon)"
if ($e.DisplayVersion -ne $version) { throw 'Zła wersja na liście aplikacji' }
$exe = Join-Path $dir 'Launchpad Studio.exe'

Add-Type -AssemblyName System.Drawing
$bmp = [System.Drawing.Icon]::ExtractAssociatedIcon($exe).ToBitmap()
$red = 0; $green = 0
foreach ($x in 0..($bmp.Width - 1)) { foreach ($y in 0..($bmp.Height - 1)) { $c = $bmp.GetPixel($x, $y); if ($c.R -gt 200 -and $c.G -lt 110) { $red++ }; if ($c.G -gt 180 -and $c.R -lt 110) { $green++ } } }
"Ikona programu: $red czerwonych i $green zielonych punktów"
if ($red -lt 10 -or $green -lt 3) { throw 'Program nie ma swojej ikony' }

$p = Start-Process $exe -PassThru
Start-Sleep 12
$p.Refresh()
if ($p.HasExited) { throw "Program zamknął się sam, kod $($p.ExitCode)" }
"Okno: '$($p.MainWindowTitle)'"
if ($p.MainWindowTitle -ne 'Launchpad Studio') { throw 'Okno programu się nie pokazało' }
[void]$p.CloseMainWindow(); if (-not $p.WaitForExit(10000)) { throw 'Program nie zamknął się po zamknięciu okna' }

$un = Get-ChildItem $dir -Filter 'Uninstall*.exe' | Select-Object -First 1
Start-Process $un.FullName -ArgumentList '/S' -Wait
foreach ($i in 1..30) { if (-not (Entry) -and -not (Test-Path $exe)) { 'Odinstalowano'; exit 0 }; Start-Sleep 1 }
throw 'Po odinstalowaniu coś zostało'
