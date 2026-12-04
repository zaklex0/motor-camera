$ErrorActionPreference = 'Stop'
$nativeRoot = $PSScriptRoot
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vsPath = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vsPath) { throw 'MSVC C++ build tools are required.' }
$msbuild = Join-Path $vsPath 'MSBuild/Current/Bin/MSBuild.exe'
$output = Join-Path $nativeRoot 'bin'
foreach ($platform in @('x64', 'Win32')) {
    $solutionDir = (Join-Path $nativeRoot 'softcam') + '\'
    & $msbuild (Join-Path $nativeRoot 'softcam/src/softcam/softcam.vcxproj') /m /p:Configuration=Release "/p:Platform=$platform" "/p:SolutionDir=$solutionDir" /p:RuntimeLibrary=MultiThreaded /p:PlatformToolset=v143 /verbosity:minimal
    if ($LASTEXITCODE -ne 0) { throw "Camera build failed for $platform" }
    $destination = Join-Path $output $platform
    New-Item -ItemType Directory -Force -Path $destination | Out-Null
    Copy-Item -LiteralPath (Join-Path $nativeRoot "softcam/dist/bin/$platform/softcam.dll") -Destination (Join-Path $destination 'kadr-camera.dll')
}
$bridge = Join-Path $output 'x64/kadr-bridge.exe'
$bridgeSource = Join-Path $nativeRoot 'bridge.cpp'
Import-Module (Join-Path $vsPath 'Common7/Tools/Microsoft.VisualStudio.DevShell.dll')
Enter-VsDevShell -VsInstallPath $vsPath -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64'
& cl.exe /nologo /O2 /MT /EHsc /std:c++17 $bridgeSource "/Fe:$bridge" "/Fo:$output\bridge.obj"
if ($LASTEXITCODE -ne 0) { throw 'Camera bridge build failed.' }
