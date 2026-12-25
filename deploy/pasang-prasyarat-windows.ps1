# Wizard pemasangan otomatis prasyarat Windows untuk Manajemen Sekolah.
# Mendukung paket Windows Standalone (`paket:build`) maupun paket Docker (`image:build`).
# Kompatibel dengan Windows PowerShell 5.1 bawaan Windows 10/11 (tanpa dependensi eksternal).

[CmdletBinding()]
param(
    [switch]$PeriksaSaja
)

$ErrorActionPreference = 'Continue'
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {
}

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ReportFile = Join-Path $RootDir 'HASIL-PRASYARAT.txt'
$ModePaketDocker = Test-Path (Join-Path $RootDir 'docker-compose.yml')
$ModeLabel = if ($ModePaketDocker) { 'Paket Docker (Windows + WSL 2)' } else { 'Paket Windows Standalone (tanpa Docker)' }

# --- Helper deteksi sistem & aplikasi ---

function Test-IsAdmin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-OsInfo {
    $os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction SilentlyContinue
    $cs = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction SilentlyContinue
    $ramGb = if ($cs -and $cs.TotalPhysicalMemory) { [math]::Round($cs.TotalPhysicalMemory / 1GB, 1) } else { 0 }
    $caption = if ($os) { "$($os.Caption) (Build $($os.BuildNumber))" } else { [Environment]::OSVersion.VersionString }
    $arch = if ([Environment]::Is64BitOperatingSystem) { 'x64' } else { 'x86' }
    return [pscustomobject]@{
        Hostname = $env:COMPUTERNAME
        OsLabel  = $caption
        Arch     = $arch
        RamGb    = $ramGb
        IsAdmin  = (Test-IsAdmin)
    }
}

function Test-CommandExists {
    param([string]$Name)
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Get-WslStatus {
    $adaWsl = Test-CommandExists 'wsl.exe'
    if (-not $adaWsl) {
        return [pscustomobject]@{ WslSiap = $false; UbuntuAda = $false; Detail = 'wsl.exe tidak ditemukan' }
    }
    $listRaw = & wsl.exe --list --quiet 2>$null
    $exitList = $LASTEXITCODE
    $distros = @()
    if ($exitList -eq 0 -and $listRaw) {
        foreach ($line in $listRaw) {
            $clean = ($line -replace "`0", '').Trim()
            if ($clean) { $distros += $clean }
        }
    }
    $ubuntuAda = [bool]($distros | Where-Object { $_ -match '^Ubuntu' } | Select-Object -First 1)
    $wslStatusRaw = & wsl.exe --status 2>$null
    $wslSiap = ($LASTEXITCODE -eq 0)
    $detail = if ($ubuntuAda) {
        "WSL aktif (distro: $($distros -join ', '))"
    } elseif ($wslSiap) {
        'WSL aktif, distro Ubuntu belum terpasang'
    } else {
        'WSL 2 belum diaktifkan'
    }
    return [pscustomobject]@{
        WslSiap   = $wslSiap
        UbuntuAda = $ubuntuAda
        Distros   = $distros
        Detail    = $detail
    }
}

function Test-DockerWslInstalled {
    param([bool]$UbuntuAda)
    if (-not $UbuntuAda) { return $false }
    & wsl.exe -d Ubuntu -- sh -c 'command -v docker >/dev/null 2>&1' 2>$null
    return ($LASTEXITCODE -eq 0)
}

function Test-DockerDesktopInstalled {
    if (Test-Path "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe") { return $true }
    if (Test-CommandExists 'docker.exe') { return $true }
    return $false
}

function Get-CloudflaredExe {
    $cmd = Get-Command 'cloudflared.exe' -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $kandidat = @(
        "$env:ProgramFiles\cloudflared\cloudflared.exe",
        "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe"
    )
    foreach ($p in $kandidat) {
        if ($p -and (Test-Path $p)) { return $p }
    }
    return $null
}

function Test-TailscaleInstalled {
    if (Test-CommandExists 'tailscale.exe') { return $true }
    if (Test-Path "$env:ProgramFiles\Tailscale\tailscale.exe") { return $true }
    return $false
}

function Read-YaTidak {
    param(
        [string]$Prompt,
        [bool]$DefaultYa = $true
    )
    $hint = if ($DefaultYa) { 'Y/t' } else { 'y/T' }
    $ans = (Read-Host "$Prompt [$hint]").Trim().ToLowerInvariant()
    if ([string]::IsNullOrEmpty($ans)) { return $DefaultYa }
    return ($ans -eq 'y' -or $ans -eq 'ya' -or $ans -eq 'yes')
}

function Add-HasilLangkah {
    param(
        [System.Collections.Generic.List[object]]$Daftar,
        [string]$Status,
        [string]$Nama,
        [string]$Detail
    )
    $Daftar.Add([pscustomobject]@{
        Status = $Status
        Nama   = $Nama
        Detail = $Detail
    })
}

function Install-ViaWingetAtauFallback {
    param(
        [string]$NamaTampil,
        [string]$WingetId,
        [string]$FallbackUrl,
        [string]$FallbackExt,
        [string]$SilentArgs,
        [bool]$AdaWinget
    )
    if ($AdaWinget) {
        Write-Host "  -> Memasang $NamaTampil lewat winget ($WingetId)..."
        & winget.exe install -e --id $WingetId --accept-package-agreements --accept-source-agreements --silent
        if ($LASTEXITCODE -eq 0) {
            return [pscustomobject]@{ Ok = $true; Metode = "winget ($WingetId)"; Pesan = "$NamaTampil berhasil dipasang lewat winget." }
        }
        Write-Host "  -> winget gagal (kode $LASTEXITCODE), mencoba unduh installer resmi..."
    }

    $tempFile = Join-Path $env:TEMP ("kos-installer-" + [guid]::NewGuid().ToString('N').Substring(0, 8) + $FallbackExt)
    try {
        Write-Host "  -> Mengunduh installer resmi $NamaTampil dari $FallbackUrl ..."
        Invoke-WebRequest -Uri $FallbackUrl -OutFile $tempFile -UseBasicParsing -TimeoutSec 180
        if (-not (Test-Path $tempFile) -or (Get-Item $tempFile).Length -eq 0) {
            throw 'Berkas unduhan kosong.'
        }
        Write-Host "  -> Menjalankan pemasangan $NamaTampil..."
        if ($FallbackExt -eq '.msi') {
            $proc = Start-Process -FilePath 'msiexec.exe' -ArgumentList "/i `"$tempFile`" /qn /norestart" -Wait -PassThru
        } else {
            $proc = Start-Process -FilePath $tempFile -ArgumentList $SilentArgs -Wait -PassThru
        }
        if ($proc.ExitCode -eq 0 -or $proc.ExitCode -eq 3010) {
            $catatanRestart = if ($proc.ExitCode -eq 3010) { ' (Windows meminta restart)' } else { '' }
            return [pscustomobject]@{ Ok = $true; Metode = 'installer resmi'; Pesan = "$NamaTampil berhasil dipasang lewat installer resmi$catatanRestart." }
        }
        return [pscustomobject]@{ Ok = $false; Metode = 'installer resmi'; Pesan = "Installer berhenti dengan kode $($proc.ExitCode). Unduh manual di: $FallbackUrl" }
    } catch {
        return [pscustomobject]@{ Ok = $false; Metode = 'unduhan langsung'; Pesan = "Gagal mengunduh/memasang ($($_.Exception.Message)). Pastikan PC tersambung internet atau unduh manual di: $FallbackUrl" }
    } finally {
        if (Test-Path $tempFile) { Remove-Item -Force $tempFile -ErrorAction SilentlyContinue }
    }
}

function Format-LaporanPrasyarat {
    param(
        [object]$Info,
        [string]$ModePaket,
        [System.Collections.Generic.List[object]]$Langkah,
        [hashtable]$Perubahan,
        [bool]$PerluRestart,
        [bool]$AdaDockerWsl,
        [bool]$AdaDockerDesktop,
        [bool]$AdaCloudflared,
        [bool]$AdaTailscale
    )
    $garis = '=' * 70
    $sub = '-' * 70
    $out = New-Object System.Collections.Generic.List[string]

    $out.Add($garis)
    $out.Add('LAPORAN PEMASANGAN PRASYARAT WINDOWS - MANAJEMEN SEKOLAH')
    $out.Add($garis)
    $out.Add("Perangkat  : $($Info.Hostname) ($($Info.OsLabel) / $($Info.Arch) / RAM $($Info.RamGb) GB)")
    $out.Add("Hak akses  : $(if ($Info.IsAdmin) { 'Administrator' } else { 'User biasa' })")
    $out.Add("Konteks    : $ModePaket")
    $out.Add('')

    $out.Add('1. RINGKASAN STATUS')
    $out.Add($sub)
    foreach ($item in $Langkah) {
        $label = switch ($item.Status) {
            'berhasil'      { '[BERHASIL]     ' }
            'gagal'         { '[GAGAL]        ' }
            'perlu_restart' { '[PERLU RESTART]' }
            default         { '[DILEWATI]     ' }
        }
        $out.Add("$label $($item.Nama)")
        if ($item.Detail) { $out.Add("                $($item.Detail)") }
    }
    $out.Add('')

    $out.Add('2. PERUBAHAN YANG SUDAH DILAKUKAN')
    $out.Add($sub)
    $out.Add("- WSL 2 + Ubuntu      : $($Perubahan['wsl'])")
    $out.Add("- Docker              : $($Perubahan['docker'])")
    $out.Add("- Cloudflare Tunnel   : $($Perubahan['cloudflared'])")
    $out.Add("- Service Tunnel      : $($Perubahan['cloudflared_service'])")
    $out.Add("- Tailscale VPN       : $($Perubahan['tailscale'])")
    $out.Add('- Coraza WAF & CrowdSec: sudah dibundel di dalam image Docker (tidak perlu install di Windows)')
    $out.Add('')

    $out.Add('3. CARA CEK, UBAH, ATAU COPOT MANUAL')
    $out.Add($sub)
    $out.Add('- Cek status WSL 2 & Ubuntu:')
    $out.Add('  Jalankan di Command Prompt: wsl --status  dan  wsl --list --verbose')
    $out.Add('  Copot Ubuntu (bila perlu): wsl --unregister Ubuntu')
    $out.Add('- Cek atau copot Docker:')
    if ($AdaDockerWsl) {
        $out.Add('  Docker Engine WSL 2: buka Ubuntu -> jalankan: docker version')
        $out.Add('  Copot di Ubuntu    : sudo apt purge -y docker-ce docker-ce-cli containerd.io docker-compose-plugin')
    }
    if ($AdaDockerDesktop) {
        $out.Add('  Docker Desktop     : Settings -> Apps -> Installed apps -> Docker Desktop')
        $out.Add('  Atau PowerShell    : winget uninstall Docker.DockerDesktop')
    }
    if (-not $AdaDockerWsl -and -not $AdaDockerDesktop) {
        $out.Add('  Docker Desktop: winget uninstall Docker.DockerDesktop | Docker WSL 2: sudo apt purge docker-ce')
    }
    $out.Add('- Cek, pasang token nanti, atau copot Cloudflare Tunnel (cloudflared):')
    $out.Add('  Pasang token nanti : buka Command Prompt (Run as administrator) lalu jalankan:')
    $out.Add('                       cloudflared.exe service install <TOKEN_DARI_DASH_CLOUDFLARE>')
    $out.Add('  Copot service      : cloudflared.exe service uninstall')
    $out.Add('  Copot aplikasi     : winget uninstall Cloudflare.cloudflared (atau lewat Settings -> Apps)')
    $out.Add('- Cek atau copot Tailscale:')
    $out.Add('  Login / kelola     : klik ikon Tailscale di pojok kanan bawah -> Log in')
    $out.Add('  Copot aplikasi     : winget uninstall Tailscale.tailscale (atau lewat Settings -> Apps)')
    $out.Add('- Bila ada error saat pemasangan:')
    $out.Add('  WSL gagal install  : pastikan virtualisasi BIOS (Intel VT-x / AMD-V) aktif, lalu jalankan: wsl --update')
    $out.Add('  Cloudflared bentrok: bila service lama sudah ada, jalankan: cloudflared.exe service uninstall lalu install ulang')
    $out.Add('  Docker WSL terkunci: bila muncul error dpkg lock (unattended-upgrade), tunggu 2-3 menit lalu ulangi wizard')
    $out.Add('')

    $out.Add('4. LANGKAH BERIKUTNYA')
    $out.Add($sub)
    $no = 1
    if ($PerluRestart) {
        $out.Add("$no. RESTART Windows 1x sekarang agar WSL 2 aktif sepenuhnya.")
        $no++
        $out.Add("$no. Setelah menyala, buka aplikasi Ubuntu dari Start Menu untuk membuat username & password Linux,")
        $out.Add('   lalu jalankan ulang Pasang-Prasyarat-Windows.cmd untuk melanjutkan pemasangan Docker Engine di WSL 2.')
        $no++
    }
    if ($ModePaketDocker) {
        $out.Add("$no. Buka terminal Ubuntu WSL 2 (Run as administrator bila ingin Windows Firewall & RDP ikut diatur),")
        $out.Add('   salin folder paket Docker ke disk Linux native (/opt/manajemen-sekolah) agar performa DB cepat,')
        $out.Add('   muat image (`docker load -i manajemen-sekolah-*.tar`), lalu jalankan: sudo bash siapkan-server.sh')
        $no++
    } else {
        $out.Add("$no. Untuk paket Windows Standalone di folder ini, lanjutkan dengan klik kanan Siapkan.cmd -> Run as administrator.")
        $no++
    }
    if ($AdaCloudflared) {
        $out.Add("$no. Atur Public Hostname di dash.cloudflare.com mengikuti README.md bagian 'Cloudflare Tunnel'.")
        $no++
    }
    if ($AdaTailscale) {
        $out.Add("$no. Login Tailscale di pojok kanan bawah untuk mendapatkan IP privat 100.x.y.z (lihat KEAMANAN-SERVER.md Bag. 3).")
    }
    $out.Add($garis)

    return ($out -join "`r`n") + "`r`n"
}

# --- Mulai eksekusi utama ---

Write-Host '======================================================================'
Write-Host 'WIZARD PEMASANGAN PRASYARAT WINDOWS - MANAJEMEN SEKOLAH'
Write-Host '======================================================================'
Write-Host 'Mendeteksi perangkat, OS, dan aplikasi yang sudah terpasang...'

$info = Get-OsInfo
$adaWinget = Test-CommandExists 'winget.exe'
$wslInfo = Get-WslStatus
$adaDockerWsl = Test-DockerWslInstalled -UbuntuAda $wslInfo.UbuntuAda
$adaDockerDesktop = Test-DockerDesktopInstalled
$cloudflaredExe = Get-CloudflaredExe
$adaCloudflared = [bool]$cloudflaredExe
$adaTailscale = Test-TailscaleInstalled

Write-Host ''
Write-Host 'HASIL DETEKSI PERANGKAT & PRASYARAT:'
Write-Host "  - Nama komputer      : $($info.Hostname)"
Write-Host "  - Sistem OS          : $($info.OsLabel) ($($info.Arch), RAM $($info.RamGb) GB)"
Write-Host "  - Hak akses          : $(if ($info.IsAdmin) { 'Administrator (penuh)' } else { 'User biasa (WAJIB klik kanan -> Run as administrator untuk memasang)' })"
Write-Host "  - Konteks folder     : $ModeLabel"
Write-Host "  - winget             : $(if ($adaWinget) { 'TERSEDIA' } else { 'BELUM ADA (akan memakai fallback unduhan resmi .msi/.exe)' })"
Write-Host ''
Write-Host 'STATUS APLIKASI SAAT INI:'
Write-Host "  - WSL 2 + Ubuntu     : $(if ($wslInfo.UbuntuAda) { '[TERPASANG]' } else { '[BELUM]    ' }) $($wslInfo.Detail)"
Write-Host "  - Docker (WSL 2)     : $(if ($adaDockerWsl) { '[TERPASANG]' } else { '[BELUM]    ' })"
Write-Host "  - Docker Desktop     : $(if ($adaDockerDesktop) { '[TERPASANG]' } else { '[BELUM]    ' })"
Write-Host "  - Cloudflared        : $(if ($adaCloudflared) { "[TERPASANG] $cloudflaredExe" } else { '[BELUM]    ' })"
Write-Host "  - Tailscale VPN      : $(if ($adaTailscale) { '[TERPASANG]' } else { '[BELUM]    ' })"
Write-Host '  - Coraza WAF/CrowdSec: [OTOMATIS]  Sudah dibundel di dalam image Docker (paket image:build)'

if ($PeriksaSaja) {
    Write-Host ''
    Write-Host 'Mode -PeriksaSaja selesai. Tidak ada perubahan yang dilakukan.'
    exit 0
}

if (-not $info.IsAdmin) {
    Write-Host ''
    Write-Host '[PERHATIAN] Skrip ini dijalankan TANPA hak Administrator.'
    Write-Host '  Pemasangan WSL 2, Docker, Cloudflared Service, dan Tailscale membutuhkan hak Administrator.'
    Write-Host '  Tutup jendela ini, klik kanan Pasang-Prasyarat-Windows.cmd -> pilih "Run as administrator".'
    exit 1
}

if (-not $ModePaketDocker) {
    Write-Host ''
    Write-Host '[INFO] Folder ini adalah Paket Windows Standalone (tidak berisi docker-compose.yml).'
    Write-Host '       Fokus prasyarat di sini adalah Cloudflared & Tailscale.'
    Write-Host '       WSL 2 & Docker tetap tersedia di bawah (bawaan: Tidak) bila Anda juga menyiapkan Docker.'
}

$disetujui = $false
$mauWsl = $false
$pilihanDocker = '3'
$mauCloudflared = $false
$tokenCloudflare = ''
$mauTailscale = $false

while (-not $disetujui) {
    Write-Host ''
    Write-Host 'Tekan Enter langsung untuk menerima nilai bawaan di dalam [ ].'
    Write-Host ''

    if ($ModePaketDocker) {
        $defWsl = -not $wslInfo.UbuntuAda
        $mauWsl = Read-YaTidak -Prompt '1. Pasang WSL 2 + Ubuntu?' -DefaultYa $defWsl

        $defDocker = if ($adaDockerWsl -or $adaDockerDesktop) { '3' } else { '1' }
        Write-Host '2. Pilihan pemasangan Docker:'
        Write-Host '   [1] Docker Engine di dalam Ubuntu WSL 2 (Disarankan: ringan & gratis tanpa batas lisensi)'
        Write-Host '   [2] Docker Desktop for Windows (ada tampilan GUI)'
        Write-Host '   [3] Lewati (tidak pasang Docker)'
        $inDocker = (Read-Host "   Pilih Docker [1/2/3] [$defDocker]").Trim()
        $pilihanDocker = if ($inDocker -in @('1', '2', '3')) { $inDocker } else { $defDocker }

        $mauCloudflared = Read-YaTidak -Prompt '3. Pasang Cloudflare Tunnel (cloudflared) untuk tembus CGNAT pakai domain?' -DefaultYa (-not $adaCloudflared)
        $tokenCloudflare = ''
        if ($mauCloudflared -or $adaCloudflared) {
            $tokenCloudflare = (Read-Host '   (Opsional) Tempel token Cloudflare Tunnel dari dash.cloudflare.com (Enter untuk lewati)').Trim()
        }

        $mauTailscale = Read-YaTidak -Prompt '4. Pasang Tailscale (VPN privat staf tanpa beli domain)?' -DefaultYa (-not $adaTailscale)
    } else {
        $mauCloudflared = Read-YaTidak -Prompt '1. Pasang Cloudflare Tunnel (cloudflared) untuk tembus CGNAT pakai domain?' -DefaultYa (-not $adaCloudflared)
        $tokenCloudflare = ''
        if ($mauCloudflared -or $adaCloudflared) {
            $tokenCloudflare = (Read-Host '   (Opsional) Tempel token Cloudflare Tunnel dari dash.cloudflare.com (Enter untuk lewati)').Trim()
        }

        $mauTailscale = Read-YaTidak -Prompt '2. Pasang Tailscale (VPN privat staf tanpa beli domain)?' -DefaultYa (-not $adaTailscale)

        $mauWsl = Read-YaTidak -Prompt '3. (Opsional untuk paket Docker) Pasang WSL 2 + Ubuntu?' -DefaultYa $false
        $pilihanDocker = '3'
        if ($mauWsl -or $wslInfo.UbuntuAda) {
            Write-Host '4. (Opsional untuk paket Docker) Pasang Docker?'
            Write-Host '   [1] Docker Engine di dalam Ubuntu WSL 2'
            Write-Host '   [2] Docker Desktop for Windows'
            Write-Host '   [3] Lewati'
            $inDocker = (Read-Host '   Pilih Docker [1/2/3] [3]').Trim()
            $pilihanDocker = if ($inDocker -in @('1', '2', '3')) { $inDocker } else { '3' }
        }
    }

    $labelDockerRencana = switch ($pilihanDocker) {
        '1' { 'PASANG Docker Engine di dalam Ubuntu WSL 2' }
        '2' { 'PASANG Docker Desktop for Windows' }
        default { 'DILEWATI' }
    }
    $labelTokenRencana = if ([string]::IsNullOrWhiteSpace($tokenCloudflare)) {
        'Tidak diisi (pasang nanti manual)'
    } else {
        'Diisi -> langsung pasang Windows Service cloudflared (token dirahasiakan dari file log)'
    }

    Write-Host ''
    Write-Host '======================================================================'
    Write-Host 'RENCANA INSTALASI YANG AKAN DIJALANKAN'
    Write-Host '======================================================================'
    Write-Host "Perangkat : $($info.Hostname) ($($info.OsLabel) / $($info.Arch))"
    Write-Host "Konteks   : $ModeLabel"
    Write-Host ''
    Write-Host "1. WSL 2 + Ubuntu       : $(if ($mauWsl) { 'PASANG (wsl --install -d Ubuntu)' } else { 'DILEWATI' })"
    Write-Host "2. Docker               : $labelDockerRencana"
    Write-Host "3. Cloudflared          : $(if ($mauCloudflared) { 'PASANG (winget / fallback MSI resmi)' } else { 'DILEWATI' })"
    Write-Host "4. Service Tunnel Token : $labelTokenRencana"
    Write-Host "5. Tailscale VPN        : $(if ($mauTailscale) { 'PASANG (winget / fallback MSI resmi)' } else { 'DILEWATI' })"
    Write-Host '======================================================================'
    Write-Host ''
    Write-Host 'Apakah semua pilihan di atas sudah benar dan ingin dijalankan?'
    Write-Host '  [1] Ya, jalankan semua sekarang'
    Write-Host '  [2] Ulangi pengaturan dari awal'
    Write-Host '  [3] Keluar (batal, tidak ada yang dipasang)'
    $konfirm = (Read-Host 'Pilihan [1/2/3] [1]').Trim()
    if ([string]::IsNullOrEmpty($konfirm)) { $konfirm = '1' }

    if ($konfirm -eq '1') {
        $disetujui = $true
    } elseif ($konfirm -eq '3') {
        Write-Host ''
        Write-Host 'Dibatalkan. Tidak ada aplikasi atau pengaturan sistem yang diubah.'
        exit 0
    } else {
        Write-Host ''
        Write-Host 'Mengulang pengaturan dari awal...'
    }
}

$langkah = New-Object System.Collections.Generic.List[object]
$perubahan = @{
    wsl                 = if ($wslInfo.UbuntuAda) { 'Sudah terpasang sebelumnya' } else { 'Tidak dipasang' }
    docker              = if ($adaDockerWsl) { 'Docker Engine WSL 2 sudah terpasang' } elseif ($adaDockerDesktop) { 'Docker Desktop sudah terpasang' } else { 'Tidak dipasang' }
    cloudflared         = if ($adaCloudflared) { 'Sudah terpasang sebelumnya' } else { 'Tidak dipasang' }
    cloudflared_service = 'Tidak dipasang'
    tailscale           = if ($adaTailscale) { 'Sudah terpasang sebelumnya' } else { 'Tidak dipasang' }
}
$perluRestartWsl = $false
$terpasangDockerWsl = $adaDockerWsl
$terpasangDockerDesktop = $adaDockerDesktop
$terpasangCloudflared = $adaCloudflared
$terpasangTailscale = $adaTailscale

# 1. WSL 2 + Ubuntu
if (-not $mauWsl) {
    Add-HasilLangkah -Daftar $langkah -Status 'dilewati' -Nama 'Memasang WSL 2 + Ubuntu' -Detail $(if ($wslInfo.UbuntuAda) { 'Sudah terpasang sebelumnya.' } else { 'Dipilih untuk dilewati.' })
} elseif ($wslInfo.UbuntuAda) {
    Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang WSL 2 + Ubuntu' -Detail 'WSL 2 dan Ubuntu sudah terpasang di PC ini.'
} else {
    Write-Host ''
    Write-Host '[1/5] Memasang WSL 2 + Ubuntu (wsl --install -d Ubuntu --no-launch)...'
    & wsl.exe --install -d Ubuntu --no-launch
    if ($LASTEXITCODE -eq 0) {
        $wslBaru = Get-WslStatus
        if ($wslBaru.UbuntuAda) {
            Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang WSL 2 + Ubuntu' -Detail 'WSL 2 dan Ubuntu terpasang. Buka Ubuntu sekali dari Start Menu bila belum membuat akun Linux.'
            $perubahan['wsl'] = 'Terpasang (WSL 2 + Ubuntu)'
            $wslInfo = $wslBaru
        } else {
            $perluRestartWsl = $true
            Add-HasilLangkah -Daftar $langkah -Status 'perlu_restart' -Nama 'Memasang WSL 2 + Ubuntu' -Detail 'Fitur WSL 2 diaktifkan. Restart Windows 1x agar Ubuntu selesai terpasang.'
            $perubahan['wsl'] = 'Fitur WSL 2 aktif (menunggu restart Windows 1x)'
        }
    } else {
        Add-HasilLangkah -Daftar $langkah -Status 'gagal' -Nama 'Memasang WSL 2 + Ubuntu' -Detail "wsl --install berhenti dengan kode $LASTEXITCODE. Pastikan virtualisasi BIOS (VT-x/AMD-V) aktif dan Windows terhubung internet."
        $perubahan['wsl'] = 'Gagal dipasang (cek BIOS virtualisasi / internet)'
    }
}

# 2. Docker (Engine di WSL 2 atau Docker Desktop)
if ($pilihanDocker -eq '3') {
    Add-HasilLangkah -Daftar $langkah -Status 'dilewati' -Nama 'Memasang Docker' -Detail 'Dipilih untuk dilewati.'
} elseif ($pilihanDocker -eq '1') {
    if ($adaDockerWsl) {
        Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang Docker Engine di Ubuntu WSL 2' -Detail 'Docker Engine di Ubuntu WSL 2 sudah terpasang sebelumnya.'
    } elseif ($perluRestartWsl -or -not $wslInfo.UbuntuAda) {
        $perluRestartWsl = $true
        Add-HasilLangkah -Daftar $langkah -Status 'perlu_restart' -Nama 'Memasang Docker Engine di Ubuntu WSL 2' -Detail 'Ubuntu WSL 2 belum siap sebelum Windows direstart. Restart PC 1x, buka Ubuntu sekali, lalu jalankan ulang Pasang-Prasyarat-Windows.cmd.'
        $perubahan['docker'] = 'Menunggu restart Windows 1x (jalankan ulang wizard setelah restart)'
    } else {
        Write-Host ''
        Write-Host '[2/5] Memasang Docker Engine di dalam Ubuntu WSL 2 (resmi get.docker.com)...'
        $skripDockerWsl = @'
set -e
export DEBIAN_FRONTEND=noninteractive
# Tunggu kunci dpkg bebas bila Ubuntu baru saja menjalankan unattended-upgrade
t=0
while [ "$t" -lt 180 ]; do
  if command -v fuser >/dev/null 2>&1 && (fuser /var/lib/dpkg/lock-frontend >/dev/null 2>&1 || fuser /var/lib/dpkg/lock >/dev/null 2>&1); then
    [ "$t" -eq 0 ] && echo "  Menunggu update otomatis Ubuntu (unattended-upgrade) selesai..."
    sleep 5
    t=$((t+5))
  else
    break
  fi
done
apt-get -o DPkg::Lock::Timeout=180 update -qq
apt-get -o DPkg::Lock::Timeout=180 install -y -qq ca-certificates curl
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker 2>/dev/null || service docker start || true
DEF_USER=$(awk -F: '$3>=1000 && $3<60000 {print $1; exit}' /etc/passwd)
[ -n "$DEF_USER" ] && usermod -aG docker "$DEF_USER" || true
'@
        $skripDockerWsl = $skripDockerWsl -replace "`r`n", "`n"
        & wsl.exe -d Ubuntu -u root -- bash -c $skripDockerWsl
        if ($LASTEXITCODE -eq 0) {
            $terpasangDockerWsl = $true
            Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang Docker Engine di Ubuntu WSL 2' -Detail 'Docker Engine + Docker Compose plugin terpasang di Ubuntu WSL 2.'
            $perubahan['docker'] = 'Terpasang: Docker Engine di Ubuntu WSL 2'
        } else {
            Add-HasilLangkah -Daftar $langkah -Status 'gagal' -Nama 'Memasang Docker Engine di Ubuntu WSL 2' -Detail "Gagal memasang di Ubuntu (kode $LASTEXITCODE). Pastikan Ubuntu sudah selesai setup akun awal, PC terhubung internet, dan bila ada update Ubuntu berjalan tunggu 2-3 menit lalu ulangi wizard."
            $perubahan['docker'] = 'Gagal dipasang di Ubuntu WSL 2'
        }
    }
} elseif ($pilihanDocker -eq '2') {
    if ($adaDockerDesktop) {
        Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang Docker Desktop for Windows' -Detail 'Docker Desktop sudah terpasang sebelumnya.'
    } else {
        Write-Host ''
        Write-Host '[2/5] Memasang Docker Desktop for Windows...'
        $resDocker = Install-ViaWingetAtauFallback `
            -NamaTampil 'Docker Desktop' `
            -WingetId 'Docker.DockerDesktop' `
            -FallbackUrl 'https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe' `
            -FallbackExt '.exe' `
            -SilentArgs 'install --quiet --accept-license --backend=wsl-2' `
            -AdaWinget $adaWinget
        if ($resDocker.Ok) {
            $terpasangDockerDesktop = $true
            Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang Docker Desktop for Windows' -Detail $resDocker.Pesan
            $perubahan['docker'] = "Terpasang: Docker Desktop ($($resDocker.Metode))"
        } else {
            Add-HasilLangkah -Daftar $langkah -Status 'gagal' -Nama 'Memasang Docker Desktop for Windows' -Detail $resDocker.Pesan
            $perubahan['docker'] = 'Gagal dipasang (lihat tautan resmi pada detail)'
        }
    }
}

# 3. Cloudflared
if (-not $mauCloudflared) {
    Add-HasilLangkah -Daftar $langkah -Status 'dilewati' -Nama 'Memasang Cloudflare Tunnel (cloudflared)' -Detail $(if ($adaCloudflared) { 'Sudah terpasang sebelumnya.' } else { 'Dipilih untuk dilewati.' })
} elseif ($adaCloudflared) {
    Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang Cloudflare Tunnel (cloudflared)' -Detail "Sudah terpasang di: $cloudflaredExe"
} else {
    Write-Host ''
    Write-Host '[3/5] Memasang Cloudflare Tunnel (cloudflared)...'
    $resCf = Install-ViaWingetAtauFallback `
        -NamaTampil 'cloudflared' `
        -WingetId 'Cloudflare.cloudflared' `
        -FallbackUrl 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.msi' `
        -FallbackExt '.msi' `
        -SilentArgs '' `
        -AdaWinget $adaWinget
    if ($resCf.Ok) {
        $terpasangCloudflared = $true
        $cloudflaredExe = Get-CloudflaredExe
        Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang Cloudflare Tunnel (cloudflared)' -Detail $resCf.Pesan
        $perubahan['cloudflared'] = "Terpasang ($($resCf.Metode))"
    } else {
        Add-HasilLangkah -Daftar $langkah -Status 'gagal' -Nama 'Memasang Cloudflare Tunnel (cloudflared)' -Detail $resCf.Pesan
        $perubahan['cloudflared'] = 'Gagal dipasang'
    }
}

# 4. Pasang Windows Service Cloudflare Tunnel bila token diisi
if ([string]::IsNullOrWhiteSpace($tokenCloudflare)) {
    Add-HasilLangkah -Daftar $langkah -Status 'dilewati' -Nama 'Memasang Windows Service Cloudflare Tunnel' -Detail 'Token tidak diisi. Bisa dipasang kapan saja lewat perintah di Bagian 3.'
} elseif (-not $terpasangCloudflared) {
    Add-HasilLangkah -Daftar $langkah -Status 'gagal' -Nama 'Memasang Windows Service Cloudflare Tunnel' -Detail 'cloudflared belum terpasang sehingga service tidak bisa didaftarkan.'
    $perubahan['cloudflared_service'] = 'Gagal (cloudflared tidak tersedia)'
} else {
    Write-Host ''
    Write-Host '[4/5] Mendaftarkan Windows Service cloudflared dengan token Anda...'
    $cfBin = if ($cloudflaredExe) { $cloudflaredExe } else { 'cloudflared.exe' }
    $svcCfLama = Get-Service -Name 'Cloudflared' -ErrorAction SilentlyContinue
    if ($svcCfLama) {
        Add-HasilLangkah -Daftar $langkah -Status 'dilewati' -Nama 'Memasang Windows Service Cloudflare Tunnel' -Detail 'Service Windows "Cloudflared" sudah terdaftar sebelumnya. Untuk mengganti token, buka CMD Admin lalu jalankan: cloudflared.exe service uninstall diikuti cloudflared.exe service install <TOKEN>.'
        $perubahan['cloudflared_service'] = 'Sudah ada service lama (uninstall dulu bila ingin ganti token)'
    } else {
        & $cfBin service install $tokenCloudflare
        if ($LASTEXITCODE -eq 0) {
            Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang Windows Service Cloudflare Tunnel' -Detail 'Service cloudflared aktif dan otomatis menyala tiap Windows hidup (token tidak disimpan ke HASIL-PRASYARAT.txt).'
            $perubahan['cloudflared_service'] = 'Aktif sebagai Windows Service (token dirahasiakan)'
        } else {
            Add-HasilLangkah -Daftar $langkah -Status 'gagal' -Nama 'Memasang Windows Service Cloudflare Tunnel' -Detail "cloudflared service install gagal (kode $LASTEXITCODE). Periksa keabsahan token atau jalankan manual sesuai Bagian 3."
            $perubahan['cloudflared_service'] = 'Gagal didaftarkan'
        }
    }
}

# 5. Tailscale
if (-not $mauTailscale) {
    Add-HasilLangkah -Daftar $langkah -Status 'dilewati' -Nama 'Memasang Tailscale VPN' -Detail $(if ($adaTailscale) { 'Sudah terpasang sebelumnya.' } else { 'Dipilih untuk dilewati.' })
} elseif ($adaTailscale) {
    Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang Tailscale VPN' -Detail 'Tailscale sudah terpasang di PC ini.'
} else {
    Write-Host ''
    Write-Host '[5/5] Memasang Tailscale VPN...'
    $resTs = Install-ViaWingetAtauFallback `
        -NamaTampil 'Tailscale' `
        -WingetId 'Tailscale.tailscale' `
        -FallbackUrl 'https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi' `
        -FallbackExt '.msi' `
        -SilentArgs '' `
        -AdaWinget $adaWinget
    if ($resTs.Ok) {
        $terpasangTailscale = $true
        Add-HasilLangkah -Daftar $langkah -Status 'berhasil' -Nama 'Memasang Tailscale VPN' -Detail $resTs.Pesan
        $perubahan['tailscale'] = "Terpasang ($($resTs.Metode))"
    } else {
        Add-HasilLangkah -Daftar $langkah -Status 'gagal' -Nama 'Memasang Tailscale VPN' -Detail $resTs.Pesan
        $perubahan['tailscale'] = 'Gagal dipasang'
    }
}

$laporan = Format-LaporanPrasyarat `
    -Info $info `
    -ModePaket $ModeLabel `
    -Langkah $langkah `
    -Perubahan $perubahan `
    -PerluRestart $perluRestartWsl `
    -AdaDockerWsl $terpasangDockerWsl `
    -AdaDockerDesktop $terpasangDockerDesktop `
    -AdaCloudflared $terpasangCloudflared `
    -AdaTailscale $terpasangTailscale

Write-Host ''
Write-Host $laporan
[System.IO.File]::WriteAllText($ReportFile, $laporan, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Ringkasan laporan disimpan ke: $ReportFile"
