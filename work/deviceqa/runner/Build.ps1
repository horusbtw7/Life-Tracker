param(
    [Parameter(Mandatory)][string]$Jdk,
    [Parameter(Mandatory)][string]$BuildTools,
    [Parameter(Mandatory)][string]$AndroidJar,
    [Parameter(Mandatory)][string]$SigningDirectory,
    [Parameter(Mandatory)][string]$Apk,
    [string]$BuildDirectory = (Join-Path $PSScriptRoot 'build')
)
# Windows PowerShell 7 and the official JDK 17 / Android 35 SDK tools.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$env:JAVA_HOME = (Resolve-Path -LiteralPath $Jdk).Path
$BuildTools = (Resolve-Path -LiteralPath $BuildTools).Path
$AndroidJar = (Resolve-Path -LiteralPath $AndroidJar).Path
$source = Join-Path $PSScriptRoot 'app/src/main'
$Apk = [IO.Path]::GetFullPath($Apk)
$run = Join-Path $BuildDirectory ([Guid]::NewGuid().ToString('N'))
$classes = Join-Path $run 'classes'
$generated = Join-Path $run 'generated'
$dex = Join-Path $run 'dex'
foreach ($dir in $classes,$generated,$dex,$SigningDirectory,(Split-Path $Apk)) {
    New-Item -Force -ItemType Directory -Path $dir | Out-Null
}
$resources = Join-Path $run 'resources.zip'
$unsigned = Join-Path $run 'unsigned.apk'
$aligned = Join-Path $run 'aligned.apk'
$bytecode = Join-Path $run 'classes.jar'
$aapt = Join-Path $BuildTools 'aapt2.exe'
& $aapt compile --dir "$source/res" -o $resources
& $aapt link -o $unsigned --manifest "$source/AndroidManifest.xml" -I $AndroidJar --java $generated -A "$source/assets" --min-sdk-version 26 --target-sdk-version 33 --replace-version --version-code 2 --version-name '1.1' $resources
$sources = @(Get-ChildItem -Recurse -Path "$source/java",$generated -Filter '*.java' | ForEach-Object FullName)
& "$env:JAVA_HOME/bin/javac.exe" -encoding UTF-8 --release 8 -classpath $AndroidJar -d $classes @sources
& "$env:JAVA_HOME/bin/jar.exe" "-J-Djava.io.tmpdir=$run" --create --file $bytecode -C $classes .
& "$env:JAVA_HOME/bin/java.exe" -cp "$BuildTools/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --release --lib $AndroidJar --output $dex $bytecode
Add-Type -AssemblyName System.IO.Compression
$zip = [IO.Compression.ZipFile]::Open($unsigned, 'Update')
try {
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$dex/classes.dex", 'classes.dex', 'NoCompression') | Out-Null
} finally { $zip.Dispose() }
& "$BuildTools/zipalign.exe" -f -p 4 $unsigned $aligned

# Preserve this user's signing identity for future in-place APK updates.
$keystore = Join-Path $SigningDirectory 'nightshift.p12'
$secretFile = Join-Path $SigningDirectory 'signing.dpapi'
if (!(Test-Path $secretFile)) {
    if (Test-Path $keystore) { throw 'The signing key needs its saved password.' }
    $bytes = [byte[]]::new(36)
    [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force |
        ConvertFrom-SecureString | Set-Content -Encoding ASCII -LiteralPath $secretFile
}
$password = ConvertTo-SecureString (Get-Content -Raw -LiteralPath $secretFile).Trim()
$env:NIGHTSHIFT_SIGN_PASS = [Net.NetworkCredential]::new('', $password).Password
try {
    if (!(Test-Path $keystore)) {
        & "$env:JAVA_HOME/bin/keytool.exe" -genkeypair -alias nightshift -keystore $keystore -storetype PKCS12 -storepass:env NIGHTSHIFT_SIGN_PASS -keypass:env NIGHTSHIFT_SIGN_PASS -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Nightshift Planner'
    }
    $signer = Join-Path $BuildTools 'lib/apksigner.jar'
    $signed = Join-Path $run 'Nightshift.apk'
    & "$env:JAVA_HOME/bin/java.exe" -jar $signer sign --ks $keystore --ks-key-alias nightshift --ks-pass env:NIGHTSHIFT_SIGN_PASS --key-pass env:NIGHTSHIFT_SIGN_PASS --v4-signing-enabled false --out $signed $aligned
    & "$env:JAVA_HOME/bin/java.exe" -jar $signer verify --verbose $signed
    & "$BuildTools/zipalign.exe" -c -p 4 $signed
    Copy-Item -Force -LiteralPath $signed -Destination $Apk
} finally {
    Remove-Item Env:NIGHTSHIFT_SIGN_PASS -ErrorAction SilentlyContinue
}
Write-Output "Built $Apk"
