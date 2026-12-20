OWASP Core Rule Set (CRS) v4.31.0 sudah tertanam langsung di dalam biner
Caddy melalui paket Go `github.com/corazawaf/coraza-coreruleset/crs/v4`
(direktif `load_owasp_crs`), sehingga WAF bekerja 100% offline tanpa perlu
mengunduh berkas aturan saat kontainer atau paket Windows dijalankan.

Aturan lokal dan pengecualian khusus Manajemen Sekolah berada di:
- ../coraza.conf
- ../crs-exclusions.conf
