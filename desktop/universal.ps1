param([switch]$StageOnly,[switch]$Final,[string]$Work)
$repoRoot=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$bootstrap=Join-Path (Split-Path $repoRoot -Parent) 'Initialize-Environment.ps1'
if(Test-Path -LiteralPath $bootstrap){. $bootstrap}
if(!$env:QM_ROOT){$env:QM_ROOT=$repoRoot}
Set-Location -LiteralPath $repoRoot
$release="$env:QM_ROOT\Releases\0.2.3"
$phase2=Join-Path $env:QM_ROOT 'Build\phase2'
if(!$Work){$Work=Join-Path $phase2 "set-$([Guid]::NewGuid().ToString('N').Substring(0,8))"}
$work=[IO.Path]::GetFullPath($Work)
if(!$work.StartsWith($phase2+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Build staging must remain under Build\phase2.'}
New-Item -ItemType Directory -Force $work |Out-Null
if(!$Final){$work|Set-Content "$env:QM_ROOT\Build\phase2\latest.txt"}
$csc="$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$icon=Join-Path $repoRoot 'assets\branding\quotamate-icon.ico'
$installerIcon=Join-Path $repoRoot 'assets\branding\quotamate-installer.ico'
$flags=@('/nologo','/target:winexe','/platform:x86','/optimize+','/win32manifest:desktop\app.manifest',"/win32icon:$icon",'/codepage:65001','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll')
& $csc @flags "/out:$work\QuotaMate.exe" desktop\Universal.cs
if($LASTEXITCODE){throw 'Launcher'}
function Get-QuotaMachine([string]$Path){
 $stream=[IO.File]::OpenRead($Path)
 try{$reader=[IO.BinaryReader]::new($stream);$stream.Position=60;$offset=$reader.ReadUInt32();$stream.Position=$offset+4;return $reader.ReadUInt16()}finally{$stream.Close()}
}
if((Get-QuotaMachine "$work\QuotaMate.exe") -ne 332){throw 'launcher arch'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$inventory=@('# فهرست فایل‌های بومی','مقادیر 8664 برای x64، AA64 برای ARM64 و 014C برای راه‌انداز x86 هستند.')
foreach($arch in 'x64','arm64'){
 $runtime=if($arch -eq 'x64'){'runtime45'}else{'arm45'}
 $base="$env:QM_ROOT\Build\$runtime"
 $target="$work\$arch"
 if(!(Test-Path "$base\electron.exe")){throw 'runtime'}
 if(!(Test-Path "$target\QuotaMateCore.exe")){Copy-Item $base $target -Recurse;Rename-Item "$target\electron.exe" QuotaMateCore.exe}
 & desktop\set-pe-icon.ps1 "$target\QuotaMateCore.exe" $icon
 foreach($file in Get-ChildItem $target -Recurse -File|Where-Object Extension -in '.dll','.exe','.node'){
  $machine=Get-QuotaMachine $file.FullName
  $inventory+="- $arch / $($file.Name) • $($machine.ToString('X4'))"
  if(($arch -eq 'x64' -and $machine -ne 34404) -or ($arch -eq 'arm64' -and $machine -ne 43620)){throw $file.Name}
 }
 foreach($n in 'QuotaMate','Manage','Diagnose'){Copy-Item "$work\QuotaMate.exe" "$target\$n.exe"}
 $app="$target\resources\app"
 New-Item -ItemType Directory "$app\desktop","$app\dist-server\codex"|Out-Null
 Copy-Item dist $app -Recurse
 '{"name":"quotamate","productName":"QuotaMate","version":"0.2.3","type":"module","main":"desktop/main.mjs"}' |Set-Content "$app\package.json" -Encoding ascii
 New-Item -ItemType Directory "$app\assets\branding"|Out-Null
 Copy-Item assets\branding\quotamate-icon.ico,assets\branding\quotamate-tray.png "$app\assets\branding"
 Copy-Item LICENSE,ATTRIBUTIONS.md,THIRD_PARTY_NOTICES.md $app
 $licenses=@(@('node_modules\@fontsource-variable\vazirmatn\LICENSE','Vazirmatn-LICENSE'),@('node_modules\react\LICENSE','React-LICENSE'),@('node_modules\react-dom\LICENSE','ReactDOM-LICENSE'),@('node_modules\scheduler\LICENSE','Scheduler-LICENSE'),@('node_modules\lucide-react\LICENSE','Lucide-LICENSE'),@('node_modules\recharts\LICENSE','Recharts-LICENSE'),@('node_modules\express\LICENSE','Express-LICENSE'),@('node_modules\dotenv\LICENSE','Dotenv-LICENSE'))
 foreach($license in $licenses){Copy-Item $license[0] "$app\$($license[1]).txt"}
 foreach($name in 'analytics.mjs','group.mjs','certificate.ps1','history.mjs','diagnostic.mjs','main.mjs','preload.cjs','math.mjs','local.mjs','sync.mjs','store.mjs'){Copy-Item "desktop\$name" "$app\desktop"}
 foreach($name in 'recovery','projectUsage','sessionScan','sessionWatch','providers','official','codex\AppServerClient','codex\localThreadMetadata','codex\binary','codex\normalize'){Copy-Item "dist-server\$name.js" "$app\dist-server\$name.js"}
 foreach($guide in 'INSTALLATION_GUIDE_FA.md','USER_GUIDE_FA.md'){if(Test-Path "$release\Reports\$guide"){Copy-Item "$release\Reports\$guide" $target}}
 $list=Get-ChildItem $target -Recurse -File
 if($list|Where-Object {$_.Name -match '\.(sqlite|jsonl|log|key|pem|pair|db|env)$|^auth.json$'}){throw 'private file'}
 $list|ForEach-Object{(Get-FileHash -LiteralPath $_.FullName).Hash+' '+$_.FullName.Substring($target.Length+1)}|Set-Content "$target\files.sha256" -Encoding utf8NoBOM
 if(!$StageOnly){[IO.Compression.ZipFile]::CreateFromDirectory($target,"$work\$arch.zip",[IO.Compression.CompressionLevel]::Fastest,$false)}
}
$reportDir=Join-Path $release 'Reports';New-Item -ItemType Directory -Force $reportDir|Out-Null
$inventory|Set-Content (Join-Path $reportDir 'BINARIES_FA.md')
if(!$StageOnly){
 $out=if($Final){"$release\Official\QuotaMate-0.2.3-Universal-Setup.exe"}else{"$work\test-setup.exe"}
 $setupFlags=@($flags |Where-Object {$_ -notlike '/win32icon:*'})+@('/define:SETUP',"/win32icon:$installerIcon")
 & $csc @setupFlags "/resource:$work\x64.zip,x64.zip" "/resource:$work\arm64.zip,arm64.zip" "/out:$out" desktop\Universal.cs
 if($LASTEXITCODE -or (Get-QuotaMachine $out) -ne 332){throw 'setup'}
 Get-FileHash $out
}
Write-Output $work
