$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$out = Join-Path $PSScriptRoot '..\release\VaultPull-Uninstall.exe'
New-Item -ItemType Directory -Path (Split-Path $out) -Force | Out-Null
& (Join-Path $framework 'csc.exe') /nologo /target:winexe /platform:x64 /optimize+ /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$framework\Microsoft.VisualBasic.dll" "/out:$out" (Join-Path $PSScriptRoot 'Uninstall.cs')
if ($LASTEXITCODE -ne 0) { throw 'Failed to build VaultPull-Uninstall.exe' }
