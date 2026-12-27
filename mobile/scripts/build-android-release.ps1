[CmdletBinding()]
param(
    [switch]$Install,
    [switch]$DeviceOnly,
    [switch]$Universal,
    [string]$BuildRoot = 'C:\dl',
    [string]$CmakeRoot = 'C:\dc'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if ($env:OS -ne 'Windows_NT') {
    throw 'Bu script Windows icindir. macOS/Linux ortaminda normal Expo/Gradle akisini kullanin.'
}

if ($DeviceOnly -and $Universal) {
    throw '-DeviceOnly ve -Universal birlikte kullanilamaz.'
}

$sourceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$buildMarker = '.dublajlab-build-root'
$cmakeMarker = '.dublajlab-cmake-root'

function Initialize-SafeRoot {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][string]$Marker
    )

    $fullPath = [System.IO.Path]::GetFullPath($Path).TrimEnd('\')
    if ($fullPath -notmatch '^C:\\[A-Za-z0-9_-]{1,3}$') {
        throw "Gecici derleme yolu kisa ve C:\\ altinda olmali (ornek: C:\\dl): $fullPath"
    }

    if (Test-Path -LiteralPath $fullPath) {
        if (-not (Test-Path -LiteralPath (Join-Path $fullPath $Marker))) {
            throw "Guvenlik icin mevcut ve isaretsiz klasor kullanilmadi: $fullPath"
        }
    }
    else {
        New-Item -ItemType Directory -Path $fullPath | Out-Null
        Set-Content -LiteralPath (Join-Path $fullPath $Marker) -Value 'DublajLab generated build cache.' -Encoding ascii
    }

    return $fullPath
}

function Invoke-Checked {
    param(
        [Parameter(Mandatory = $true)][scriptblock]$Command,
        [Parameter(Mandatory = $true)][string]$Description
    )

    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "$Description basarisiz oldu (exit code: $LASTEXITCODE)."
    }
}

function Sync-Directory {
    param(
        [Parameter(Mandatory = $true)][string]$Source,
        [Parameter(Mandatory = $true)][string]$Destination
    )

    New-Item -ItemType Directory -Path $Destination -Force | Out-Null
    & robocopy $Source $Destination /MIR /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) {
        throw "Kaynak klasor kopyalanamadi: $Source (robocopy: $LASTEXITCODE)"
    }
}

$resolvedBuildRoot = Initialize-SafeRoot -Path $BuildRoot -Marker $buildMarker
$resolvedCmakeRoot = Initialize-SafeRoot -Path $CmakeRoot -Marker $cmakeMarker
if ($resolvedBuildRoot -eq $resolvedCmakeRoot) {
    throw 'BuildRoot ve CmakeRoot farkli klasorler olmali.'
}

Write-Host "[1/6] Kaynaklar kisa derleme yoluna senkronize ediliyor: $resolvedBuildRoot"
foreach ($directoryName in @('assets', 'scripts', 'src')) {
    Sync-Directory `
        -Source (Join-Path $sourceRoot $directoryName) `
        -Destination (Join-Path $resolvedBuildRoot $directoryName)
}

$rootFiles = @(
    '.easignore',
    '.env.example',
    '.gitignore',
    'app.json',
    'eas.json',
    'eslint.config.js',
    'expo-env.d.ts',
    'package-lock.json',
    'package.json',
    'tsconfig.json'
)

if (Test-Path -LiteralPath (Join-Path $sourceRoot '.env')) {
    $rootFiles += '.env'
}
elseif (Test-Path -LiteralPath (Join-Path $resolvedBuildRoot '.env')) {
    Remove-Item -LiteralPath (Join-Path $resolvedBuildRoot '.env') -Force
}

foreach ($fileName in $rootFiles) {
    $sourceFile = Join-Path $sourceRoot $fileName
    if (Test-Path -LiteralPath $sourceFile) {
        Copy-Item -LiteralPath $sourceFile -Destination (Join-Path $resolvedBuildRoot $fileName) -Force
    }
}

$lockFile = Join-Path $resolvedBuildRoot 'package-lock.json'
$lockHash = (Get-FileHash -LiteralPath $lockFile -Algorithm SHA256).Hash
$lockHashFile = Join-Path $resolvedBuildRoot '.package-lock.sha256'
$installedHash = if (Test-Path -LiteralPath $lockHashFile) {
    (Get-Content -LiteralPath $lockHashFile -Raw).Trim()
}
else {
    ''
}

Push-Location $resolvedBuildRoot
try {
    $dependenciesChanged = ($installedHash -ne $lockHash) -or (-not (Test-Path -LiteralPath (Join-Path $resolvedBuildRoot 'node_modules')))
    if ($dependenciesChanged) {
        Write-Host '[2/6] Bagimliliklar degisti; npm ci calistiriliyor.'
        Invoke-Checked -Description 'npm ci' -Command { npm ci --no-audit --no-fund }
        Set-Content -LiteralPath $lockHashFile -Value $lockHash -Encoding ascii
    }
    else {
        Write-Host '[2/6] package-lock degismedi; mevcut node_modules onbellegi kullaniliyor.'
    }

    $androidDirectory = Join-Path $resolvedBuildRoot 'android'
    # Icons and the splash image are baked into the native project, so they count as native inputs too.
    $nativeInputHash = (@('app.json', 'package.json', 'package-lock.json',
        'scripts\without-camera-scanners.js',
        'assets\images\icon.png', 'assets\images\android-icon-foreground.png', 'assets\images\android-icon-background.png',
        'assets\images\android-icon-monochrome.png', 'assets\images\splash-icon.png') | ForEach-Object {
        (Get-FileHash -LiteralPath (Join-Path $resolvedBuildRoot $_) -Algorithm SHA256).Hash
    }) -join ':'
    $nativeInputHashFile = Join-Path $resolvedBuildRoot '.native-input.sha256'
    $previousNativeInputHash = if (Test-Path -LiteralPath $nativeInputHashFile) {
        (Get-Content -LiteralPath $nativeInputHashFile -Raw).Trim()
    }
    else {
        ''
    }
    $nativeInputsChanged = ($previousNativeInputHash -ne $nativeInputHash) -or (-not (Test-Path -LiteralPath $androidDirectory))

    if ($nativeInputsChanged) {
        Write-Host '[3/6] Native yapilandirma degisti; Android projesi yeniden uretiliyor.'
        $prebuildArguments = @('prebuild', '--platform', 'android', '--no-install')
        if (Test-Path -LiteralPath $androidDirectory) {
            $prebuildArguments += '--clean'
        }
        Invoke-Checked -Description 'Expo prebuild' -Command {
            npx --no-install expo @prebuildArguments
        }
    }
    else {
        Write-Host '[3/6] Native yapilandirma degismedi; Expo prebuild atlandi.'
    }

    $appGradle = Join-Path $resolvedBuildRoot 'android\app\build.gradle'
    $gradleText = Get-Content -LiteralPath $appGradle -Raw
    $cmakePathForGradle = $resolvedCmakeRoot.Replace('\', '/')
    if ($gradleText -match 'buildStagingDirectory file\("[^\"]+"\)') {
        $patchedGradle = [regex]::Replace(
            $gradleText,
            'buildStagingDirectory file\("[^\"]+"\)',
            "buildStagingDirectory file(`"$cmakePathForGradle`")",
            1
        )
    }
    else {
        $pattern = 'android \{\r?\n\s+ndkVersion rootProject\.ext\.ndkVersion'
        $replacement = @"
android {
    ndkVersion rootProject.ext.ndkVersion

    // Windows MAX_PATH sinirini asmak icin C++ nesnelerini kisa bir kokte tut.
    externalNativeBuild {
        cmake {
            buildStagingDirectory file("$cmakePathForGradle")
        }
    }
"@
        $patchedGradle = [regex]::Replace($gradleText, $pattern, $replacement, 1)
        if ($patchedGradle -eq $gradleText) {
            throw 'Android build.gradle icine kisa CMake yolu uygulanamadi.'
        }
    }
    [System.IO.File]::WriteAllText(
        $appGradle,
        $patchedGradle,
        [System.Text.UTF8Encoding]::new($false)
    )

    $gradleProperties = Join-Path $resolvedBuildRoot 'android\gradle.properties'
    $gradlePropertiesText = Get-Content -LiteralPath $gradleProperties -Raw
    $gradlePropertiesText = $gradlePropertiesText.Replace(
        '-XX:MaxMetaspaceSize=512m',
        '-XX:MaxMetaspaceSize=1024m'
    )
    [System.IO.File]::WriteAllText(
        $gradleProperties,
        $gradlePropertiesText,
        [System.Text.UTF8Encoding]::new($false)
    )
    Set-Content -LiteralPath $nativeInputHashFile -Value $nativeInputHash -Encoding ascii

    $architectures = 'armeabi-v7a,arm64-v8a'
    $artifactSuffix = 'devices'

    if ($Universal) {
        $architectures = 'armeabi-v7a,arm64-v8a,x86,x86_64'
        $artifactSuffix = 'universal'
    }
    elseif ($DeviceOnly) {
        $connectedLines = @(adb devices | Select-String '\tdevice$')
        if ($LASTEXITCODE -ne 0 -or $connectedLines.Count -ne 1) {
            throw '-DeviceOnly icin tam olarak bir Android cihaz bagli ve yetkilendirilmis olmali.'
        }

        $deviceAbi = (adb shell getprop ro.product.cpu.abi).Trim()
        if ($LASTEXITCODE -ne 0 -or $deviceAbi -notin @('armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64')) {
            throw "Desteklenmeyen veya okunamayan cihaz ABI degeri: $deviceAbi"
        }
        $architectures = $deviceAbi
        $artifactSuffix = $deviceAbi
    }

    Write-Host "[4/6] Release APK derleniyor (ABI: $architectures)."
    Push-Location (Join-Path $resolvedBuildRoot 'android')
    try {
        Invoke-Checked -Description 'Gradle release build' -Command {
            .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$architectures"
        }
    }
    finally {
        Pop-Location
    }

    $appConfig = Get-Content -LiteralPath (Join-Path $sourceRoot 'app.json') -Raw | ConvertFrom-Json
    $version = $appConfig.expo.version
    $versionCode = $appConfig.expo.android.versionCode
    $apkSource = Join-Path $resolvedBuildRoot 'android\app\build\outputs\apk\release\app-release.apk'
    if (-not (Test-Path -LiteralPath $apkSource)) {
        throw "Gradle basarili gorundu ancak APK bulunamadi: $apkSource"
    }

    $artifactDirectory = Join-Path $sourceRoot 'builds'
    New-Item -ItemType Directory -Path $artifactDirectory -Force | Out-Null
    $artifactName = "dublajlab-mobile-$version-vc$versionCode-$artifactSuffix.apk"
    $artifactPath = Join-Path $artifactDirectory $artifactName
    Copy-Item -LiteralPath $apkSource -Destination $artifactPath -Force

    Write-Host "[5/6] APK hazir: $artifactPath"
    Get-Item -LiteralPath $artifactPath | Select-Object FullName, Length, LastWriteTime | Format-List
    Get-FileHash -LiteralPath $artifactPath -Algorithm SHA256 | Format-List

    if ($Install) {
        Write-Host '[6/6] APK bagli cihaza guncelleme olarak kuruluyor.'
        Invoke-Checked -Description 'ADB install' -Command { adb install -r $artifactPath }
        adb shell dumpsys package $appConfig.expo.android.package |
            Select-String 'versionCode=|versionName=|primaryCpuAbi=|lastUpdateTime='
    }
    else {
        Write-Host '[6/6] Kurulum istenmedi; APK yalnizca olusturuldu.'
    }
}
finally {
    Pop-Location
}
