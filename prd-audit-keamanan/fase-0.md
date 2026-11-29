# Fase 0 — Inventaris, register temuan, gate

Induk: `../prd-audit-keamanan.md`. Rujukan: `references/13` (gate), `references/01`.

## Tujuan

Peta lengkap titik masuk supaya fase berikutnya tidak menebak, dan gate yang mencegah titik masuk
baru lahir tanpa penjaga.

## Wajib ada

1. **Inventaris** `prd-audit-keamanan/inventaris.md` (dihasilkan skrip, bukan ditulis tangan):
   - Route Web `web-desktop/src/app/api/**/route.ts`: metode, penjaga sesi/izin yang dipanggil
     (`requireWebPermission`, `requireWebSession`, …), `assertSameOriginMutation`, rate limit.
   - Route `web-public/src/app/api/**/route.ts`: sama, plus kebijakan rate limit.
   - Command Tauri Desktop (`#[tauri::command]` di `src-tauri/src/desktop/**`) dan Mobile-only
     (`mobile_*`): izin yang diminta, apakah pra-login.
   - Pemetaan command ↔ route untuk operasi yang sama, supaya beda izin TS ↔ Rust terlihat.
2. **Register** `prd-audit-keamanan/temuan.md`: kolom `#`, fase, severity, lokasi, aktor (§2
   induk), status, keputusan, commit, relevan-perusahaan. Isi awal = T-01…T-08 induk.
3. **Gate `audit:command-guard`** (Rust): setiap `#[tauri::command]` wajib memanggil salah satu
   `require_*` ATAU memanggil penanda `akses_publik("<alasan>")` sebagai baris pertama. Penanda
   adalah kode yang terlihat di review, bukan daftar pengecualian di skrip (lihat Q-0.1).
4. **Gate `audit:route-auth`** (Web + web-public): setiap route wajib memanggil penjaga sesi/izin
   ATAU penanda publik yang sama polanya.
5. **Baseline dependensi**: `bun audit` di tiga workspace dan `cargo audit` di dua `src-tauri`,
   hasilnya ke scratchpad; ringkasan (paket, CVE, severity, ada jalur pemanggilan atau tidak) masuk
   register. Tidak meng-upgrade di fase ini; upgrade dikerjakan Fase 8, ingat `dependency-upgrade-blockers`.

## Di luar cakupan

Memperbaiki temuan. Fase 0 hanya memetakan dan memasang gate.

## Kriteria penerimaan

- Skrip inventaris menghasilkan jumlah yang sama dengan hitungan grep (saat ditulis: 356 route
  Web, 9 route publik, 466 command Desktop).
- `audit:command-guard` gagal bila `require_permission` dicabut dari satu command uji; lulus di
  `main` setelah command pra-login diberi penanda.
- `audit:route-auth` gagal bila penjaga dicabut dari satu route uji.
- Kedua gate masuk `check:quick` root.

## Urutan pengerjaan

| Langkah | Isi | Gerbang |
|---|---|---|
| 0.1 | Skrip `scripts/inventaris-keamanan.ts` → `inventaris.md` | jumlah = grep |
| 0.2 | Register `temuan.md` dengan T-01…T-08 | — |
| 0.3 | Fungsi penanda `akses_publik` (Rust) + `aksesPublik` (TS), dipasang di command/route pra-login | `cargo test` modul, `tsc` |
| 0.4 | `scripts/audit-command-guard.ts`, `scripts/audit-route-auth.ts` | tes negatif per gate |
| 0.5 | Baseline `bun audit` / `cargo audit` ke register | — |

## Pertanyaan

**Q-0.1.** Penanda `akses_publik("alasan")` di kode dianggap bukan "daftar pengecualian" menurut
`references/13`? *Rekomendasi: ya; alasannya tertulis di samping kode dan ikut ter-review, sama
seperti `assertSameOriginMutation` yang wajib dipanggil.*
