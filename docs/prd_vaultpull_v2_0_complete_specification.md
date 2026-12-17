# PRD — VaultPull v2.1 · Backup, Disaster Recovery & Local Secrets Manager

> **Versi Dokumen:** 2.1 (target rilis aplikasi tetap mengikuti §8)
> **Tanggal:** 17 Desember 2026  
> **Lokasi Project:** `E:\MY PRODUCT\vaultpull`
> **Status:** Siap untuk Implementasi Bertahap (Vertical Milestones)  
> **Lisensi Target:** Open-Source (MIT / Apache-2.0) — Flagship Engineering Portfolio

---

## 1. Ringkasan Eksekutif & Latar Belakang Masalah

Developer, indie hacker, freelancer, dan tim kecil yang mengelola aplikasi produksi di satu atau banyak VPS (Docker maupun bare-metal) sering menghadapi risiko kehilangan data total saat terjadi insiden: serangan ransomware pada provider VPS, kesalahan migrasi database, penghapusan tidak sengaja, server freeze, atau akun cloud terblokir.

Kelemahan pendekatan backup konvensional saat ini:
1. **Single Point of Failure:** Backup disimpan di VPS yang sama sehingga ikut tidak bisa diakses saat server bermasalah.
2. **Backup Parsial:** Hanya menyalin database, sementara media (MinIO/S3/uploads), Docker volumes, `.env`, dan konfigurasi reverse proxy (`Caddyfile`/Nginx) tertinggal.
3. **Rentan Ransomware:** Sinkronisasi S3 biasa (`sync --delete`) ikut menghapus atau menimpa salinan bersih di tujuan ketika data di server terenkripsi/terhapus.
4. **Silent Failure:** Cron job tampak sukses (`exit code 0`), tetapi file hasil dump kosong (`0 KB`), terpotong, atau korup—dan baru ketahuan saat bencana benar-benar terjadi.
5. **Trust Barrier:** Layanan SaaS backup pihak ketiga umumnya meminta akses SSH root atau kredensial database produksi ke server eksternal.

### Solusi: VaultPull
**VaultPull** adalah platform *backup & disaster recovery* berbasis arsitektur **pull-first** dan **zero-agent** yang terdiri dari aplikasi desktop (**Electron + TypeScript + React**) dan runner *headless* (**CLI**). Komputer lokal atau server brankas menarik snapshot database, objek S3/MinIO, volume Docker, dan file konfigurasi dari banyak VPS sekaligus ke brankas lokal terenkripsi serta cermin cloud kedua yang bersifat *immutable* (standar **`3-2-1-1-0`**).

**Prinsip Utama:** VPS produksi **tidak pernah** menyimpan kredensial menuju komputer lokal maupun penyimpanan backup kedua.

---

## 2. Target Pengguna & Positioning

### 2.1 Segmen Pengguna
* **Indie Hacker & Solo Founder:** Mengelola 1–5 VPS lintas provider, membutuhkan backup otomatis terjadwal + restore 1-klik saat migrasi atau pemulihan insiden.
* **Agensi Web & Freelancer:** Mengelola 5–25 server klien lintas stack (PostgreSQL, MySQL, MariaDB, MongoDB, SQLite, Redis), membutuhkan satu dashboard terpusat, alert Telegram/Discord, dan laporan kepatuhan backup.
* **Tim Developer Kecil:** Membutuhkan standar keamanan tinggi (enkripsi *client-side*, *host key pinning*, *object lock*) tanpa harus memasang dan merawat agent di setiap VPS.

### 2.2 Positioning sebagai Portfolio Full-Stack / Systems Engineering
VaultPull dirancang bukan sekadar aplikasi CRUD, melainkan bukti konkret penguasaan *systems engineering*, *security architecture*, *distributed reliability*, dan *modern desktop/web UI*—siap dipublikasikan sebagai *public repository* lengkap dengan binary release, diagram arsitektur, dan *automated test suite*.

---

## 3. Arsitektur Sistem & Struktur Monorepo

Untuk memisahkan logika bisnis dari UI dan memungkinkan eksekusi *headless* di server/NAS/CI, proyek dibangun dengan arsitektur **Monorepo**:

```text
vaultpull/
├── packages/
│   ├── core/          # Adapter DB/Storage, S3 SigV4, FastCDC Chunker, Envelope Crypto, Scheduler (0 dep ke Electron)
│   ├── protocol/      # Shared TypeScript types & Zod schemas (validasi IPC, config, manifest)
│   └── verifier/      # Anomaly engine, SHA-256 scrubber, Docker sandbox restore runner
├── apps/
│   ├── desktop/       # Electron 35 + React 19 + Vite 6 + Worker Threads + System Tray
│   └── cli/           # `vaultpull-cli` (headless runner memakai core engine yang sama)
└── tests/
    ├── unit/          # GFS retention, anomaly math, envelope crypto round-trip, FastCDC chunking
    └── integration/   # Dummy Postgres, MariaDB, MongoDB, Redis, MinIO via Docker Compose
```

### Alur Data Tingkat Tinggi
`VPS Target (DB / MinIO / Volume / Config)` → `SSH / ProxyJump / Auto SSH Tunnel` → `VaultPull Worker Thread (Atomic .part → FastCDC Chunk → AES-256-GCM Envelope)` → `Local Encrypted Vault` → `Parallel Fan-Out Mirror (Cloudflare R2 / Backblaze B2 Object Lock)` → `Verifier (SHA-256 + Sandbox Restore Drill)` → `Multi-Channel Alert`.

---

## 4. Spesifikasi Fungsional Lengkap (7 Layer)

### Layer 1: Universal Source & Engine Adapters (Plugin Architecture)
Setiap sumber data mengimplementasikan antarmuka `BackupAdapter` sehingga terisolasi, modular, dan mudah diperluas. Seluruh adapter mendukung **3 Mode Deployment**: *Docker Compose*, *Docker Container Langsung*, dan *Bare-Metal / Systemd*.

#### 1.1 Database Engines
| Engine | Strategi Backup | Fitur Lanjutan & Guardrails |
| :--- | :--- | :--- |
| **PostgreSQL** | Logical dump (`pg_dump` custom archive) + mode fisik `pg_basebackup` | Dukungan **WAL Archiving** (`wal_level = replica`, `archive_mode = on`, `archive_command`/`archive_library`) untuk *Point-in-Time Recovery (PITR)* + manifest checksum CRC32C. Restore otomatis pakai `--no-owner --no-privileges`. |
| **MySQL & MariaDB** | Logical dump dengan `--routines --triggers --events` | Auto-detect versi server: wajib menggunakan **`mariadb-dump`** untuk MariaDB 11.0+ (karena symlink `mysqldump` telah dihapus di Docker Official Image). Dukungan backup *binary log* untuk PITR. |
| **MongoDB** | Streaming `mongodump --archive --gzip` | Mode **`--oplog`** untuk snapshot konsisten pada *replica set*. UI otomatis memvalidasi agar `--oplog` tidak dipakai bersama single `--db`/`--collection` atau sharded cluster. |
| **SQLite** | Online Backup API / `VACUUM INTO` / `sqlite3_rsync` via SSH | Menghindari `cp` file mentah saat DB aktif agar hasil salinan terkompaksi dan *crash-safe*. |
| **Redis / Valkey** | `BGSAVE` (`dump.rdb`) & mode AOF | Kontrol `auto-aof-rewrite-percentage 0` saat salin AOF, serta dukungan alur `BACKUP START` → `LIST` → `SEAL` → `CLEANUP` untuk artefak *multi-part AOF* (BASE, INCR, Manifest). |
| **Tanpa DB** | Storage & Config only | Untuk VPS static site, reverse proxy, atau worker node. |

#### 1.2 S3 / MinIO, Volumes & Infra Discovery
* **Direct S3 API (AWS SigV4 Murni di Node.js):** Mendukung MinIO, Cloudflare R2, AWS S3, Biznet NEO Object Storage, Backblaze B2, dan DigitalOcean Spaces.
  * **Auto SSH Tunnel:** Membuka port-forwarding otomatis ke endpoint MinIO private (`127.0.0.1:9000`) tanpa perlu membuka port publik.
  * **Incremental Safe-Mirror (Anti-Ransomware):** Objek yang diubah atau dihapus di sumber tidak langsung menimpa/menghapus salinan lokal, melainkan dipindahkan ke `_versions/<timestamp>/`.
  * **Resume Multipart & Diff:** Sinkronisasi efisien berbasis ETag/hash.
* **Docker Volume Snapshot:** Mengemas volume container secara *read-only* menjadi `.tar.gz` melalui streaming SSH.
* **VPS Folder & Config Snapshot:** Mengemas `.env`, `Caddyfile`, konfigurasi Nginx, sertifikat SSL, `crontab`, dan systemd unit files.
* **PaaS Auto-Discovery:** Memindai otomatis container, database, volume, dan konfigurasi yang berjalan di **Docker Compose, Coolify, atau Dokploy** untuk membentuk satu *Disaster Recovery Bundle*.
* **Pre/Post Hook Scripts:** Eksekusi script SSH atau webhook opsional sebelum dan sesudah proses snapshot (misal: pause queue worker, flush cache, atau toggle maintenance mode).

---

### Layer 2: Storage Engine, Deduplikasi & Standar `3-2-1-1-0`
* **Content-Defined Chunking (FastCDC):** Memecah arsip/volume besar menjadi chunk berbasis konten (*Gear-based chunking*, *cut-point skipping*, *normalized chunking*) untuk deduplikasi tinggi dan penghematan bandwidth/disk, dilengkapi *garbage collector* (mark-and-sweep index) yang aman.
* **Multi-Tier Retention Policy (Grandfather-Father-Son / GFS):** Konfigurasi retensi fleksibel (per jam, harian, mingguan, bulanan, tahunan) dengan *safety floor* keras (selalu mempertahankan minimal 3 backup terbaru yang terverifikasi).
* **WORM / Object Lock Anti-Ransomware (Cloud Mirror):**
  * **Backblaze B2:** Dukungan *Object Lock* mode *governance*, *compliance*, dan *legal hold* bersama *versioning*.
  * **Cloudflare R2:** Integrasi *Bucket Locks* berbasis prefix/durasi/tanggal untuk memblokir *delete*, *overwrite*, dan *lifecycle removal* (menangani respons `HTTP 409 ObjectLockedByBucketPolicy` dengan tepat).
* **Multi-Destination Fan-Out:** Satu job backup dapat dicerminkan secara paralel ke beberapa tujuan (Local Vault + Cloudflare R2 + Backblaze B2 / NAS / SFTP) dengan antrean status dan retry independen per tujuan.

---

### Layer 3: Zero-Trust Security & Cryptography
* **Envelope Encryption (DEK/KEK):**
  * Setiap arsip/repo dienkripsi dengan **AES-256-GCM** (`.enc`) menggunakan *Data Encryption Key (DEK)* acak.
  * DEK dibungkus (*wrapped*) oleh *Key Encryption Key (KEK)* yang diturunkan dari master passphrase menggunakan `crypto.scrypt()` (native di Node 22.14.0 bawaan Electron 35) atau opsional `node-argon2` (Argon2id).
  * Rotasi master passphrase cukup me-*re-wrap* DEK tanpa mengenkripsi ulang puluhan GB arsip lama.
* **Recovery Kit & Portable Profile:**
  * Pembuatan *Emergency Recovery Key* (file JSON terenkripsi / kode cetak).
  * Fitur **Export / Import Profil Terenkripsi** agar konfigurasi VPS dan kunci dapat dipindahkan antar perangkat dengan aman.
* **Electron Security Hardening:**
  * Wajib `contextIsolation: true`, `nodeIntegration: false`, strict IPC `preload.ts` dengan validasi skema Zod.
  * Penyimpanan rahasia lokal menggunakan **Electron `safeStorage` Async API** (`isAsyncEncryptionAvailable`, `encryptStringAsync`, `decryptStringAsync`)—menghindari API sinkron yang sudah deprecated.
  * Dokumentasi transparan mengenai batas keamanan DPAPI (melindungi dari user OS lain, bukan dari malware di *userspace* yang sama).
* **SSH Hardening & Transport:**
  * **Host Key Pinning (`known_hosts`):** Modal *Trust-On-First-Use (TOFU)* saat pertama terhubung ke VPS baru dan pemblokiran otomatis jika fingerprint berubah (deteksi MITM).
  * **Autentikasi Fleksibel:** SSH Key (`~/.ssh/id_ed25519` atau file picker) dan Username + Password (diumpankan via memori menggunakan `SSH_ASKPASS` dengan `SSH_ASKPASS_REQUIRE=force`).
  * **Bastion / Jump Host (`ProxyJump`):** Dukungan koneksi ke VPS private atau jaringan mesh (Tailscale/WireGuard).
  * **Least-Privilege Generator:** Generator perintah SQL/Linux untuk membuat user database khusus backup (*read-only*) agar pengguna tidak perlu memakai akun `root`.

---

### Layer 4: Anti-Silent Failure & Automated Restore Verification
* **Integrity Manifest & Scrubbing:** Pembuatan manifest **SHA-256** per file/chunk saat backup selesai, serta jadwal *periodic scrubbing* untuk mendeteksi *bit rot* di disk lokal maupun cloud mirror.
* **Anomaly Detection Engine:** Mendeteksi kegagalan tersembunyi meski exit code `0`:
  * Penurunan ukuran backup drastis (misal turun `> 70%` dibanding rata-rata *N* backup terakhir).
  * Perubahan rasio kompresi tidak wajar atau struktur header SQL/tar terpotong.
* **Automated Sandbox Restore Drill:**
  * Scheduler periodik yang menyalakan container database sementara (Docker lokal atau target *throwaway*), men-decrypt dan me-restore snapshot terbaru, menjalankan *smoke check* (`COUNT(*)` tabel inti / `PRAGMA integrity_check`), mencatat **RTO (Recovery Time Objective) aktual**, lalu menghapus container sementara.
  * Mengirim laporan terverifikasi ke Telegram/Discord (contoh: `Verified Restorable — RTO 18s`).

---

### Layer 5: Disaster Recovery & Migration Orchestration
* **Restore 1-Klik Aman:** Modal konfirmasi destruktif wajib mengetik `RESTORE`, otomatis melakukan *auto-decrypt* untuk file `.enc` dan menambahkan flag keamanan per engine (`--no-owner --no-privileges` untuk PostgreSQL).
* **Cross-VPS Migration Wizard:** Memilih *Disaster Recovery Bundle* dari VPS A → mengarahkan ke VPS B baru → memulihkan database, volume, `.env`, dan config reverse proxy secara terurut dengan pengecekan konektivitas.
* **Point-in-Time Restore (PITR) Timeline:** Antarmuka slider waktu visual untuk database yang mengaktifkan WAL / binary log / oplog.
* **Granular / Selective Restore:** Memulihkan satu tabel tertentu, satu file konfigurasi dari `.tar.gz`, atau satu versi objek lama dari `_versions/<timestamp>/` tanpa menimpa seluruh server.
* **Dry-Run Mode:** Pratinjau perintah restore, estimasi kebutuhan ruang disk, deteksi konflik nama DB/port, dan *diff* file konfigurasi sebelum eksekusi nyata.

---

### Layer 6: Orchestration Engine, Concurrency & Observability
* **Worker Threads & Priority Queue:** Seluruh operasi berat (kompresi, FastCDC chunking, hashing SHA-256, enkripsi AES-256-GCM, upload S3) dijalankan di *worker thread* atau child process agar UI React tetap responsif 60fps.
* **Locking, Retry & Resource Throttling:**
  * Lock per-VPS dan per-service agar jadwal tidak pernah overlap.
  * *Exponential backoff + jitter* saat koneksi SSH/internet terputus.
  * *Bandwidth limiter* dan eksekusi prioritas rendah (`nice` / `ionice`) di sisi VPS agar traffic produksi tidak terganggu.
* **System Tray Scheduler & Missed-Schedule Catch-Up:** Minimize ke System Tray, opsi Auto-start OS, jadwal harian/interval/cron per service, serta deteksi jadwal terlewat saat laptop baru dinyalakan.
* **SQLite Telemetry & Secret Redaction:** Penyimpanan seluruh riwayat job, *phase timing* (`Dump → Download → Chunk/Encrypt → Mirror → Verify`), dan log di SQLite lokal dengan *sanitizer* otomatis untuk menyensor token, password, dan connection string.
* **Dead-Man's Switch (Heartbeat):** Ping opsional ke endpoint monitoring eksternal (seperti Healthchecks) setiap kali scheduler berhasil berjalan, untuk mendeteksi kondisi ketika perangkat lokal mati berhari-hari.
* **Multi-Channel Alerting & Audit Report:** Windows Native Toast, Telegram Bot, Discord Webhook, Slack, Email (SMTP), Generic Webhook, serta ekspor **Laporan Kepatuhan Backup (PDF/HTML)** per periode.

---

### Layer 7: UX Pro, Desktop & Headless CLI
* **Multi-VPS Dashboard:** Kartu service tak terbatas dengan tag provider, status terakhir, dan aksi cepat (*Test SSH*, *Backup Sekarang*, *Backup Semua*, *Duplikat*, *Hapus*).
* **Command Palette (`Ctrl+K`):** Navigasi cepat, pencarian service, dan eksekusi aksi dari keyboard.
* **Live Transfer Pipeline View:** Visualisasi progres real-time per fase lengkap dengan kecepatan transfer (MB/s) dan ETA.
* **Backup Health Calendar / Heatmap:** Tampilan kalender harian (*verified / warning / failed / missed*) per service.
* **Storage Analytics:** Statistik rasio deduplikasi FastCDC, distribusi ukuran per VPS, dan proyeksi kapasitas disk.
* **Headless CLI (`vaultpull-cli`):** Menjalankan profil, jadwal, verifikasi, dan restore dari terminal/CI/NAS menggunakan `packages/core` yang sama.

---

## 5. Spesifikasi Non-Fungsional

* **Keandalan Transfer:** Unduhan atomik ke file `.part` → verifikasi ukuran `> 0` & checksum → rename atomik ke file final. Pembersihan file sementara `/tmp` di VPS selalu dieksekusi di blok `finally`. Script remote dikirim lewat `stdin` dengan sanitasi `tr -d '\015' | sh -s`.
* **Stack Teknis:** Electron 35 · TypeScript 5.8 · React 19 · Vite 6 · `lucide-react` · Zod · Better-SQLite3 · `electron-builder` (NSIS & Portable `.exe`, serta target macOS/Linux).
* **Kompatibilitas OS:** Prioritas utama Windows 10/11 (v1.0), diikuti macOS dan Linux AppImage/deb (v1.1+).

---

## 6. Skema Data Inti (SQLite Metadata)

Tabel utama yang dikelola di database lokal VaultPull:
1. `profiles`: ID, nama, provider tag, SSH config (host, port, user, auth_type, host_key_fingerprint, proxy_jump), referensi kunci `safeStorage`.
2. `services`: ID, `profile_id`, engine (`postgres|mysql|mariadb|mongo|sqlite|redis|s3|volume|folder`), deployment_mode, schedule_cron, retention_policy_json, hooks_json.
3. `backup_runs`: ID, `service_id`, status (`running|success|warning|failed`), started_at, finished_at, size_bytes, dedup_saved_bytes, sha256_manifest, phase_timings_json, anomaly_flags_json.
4. `destinations`: ID, type (`local|r2|b2|s3|sftp`), bucket/path, object_lock_mode, status.
5. `verification_drills`: ID, `backup_run_id`, drill_type (`scrub|sandbox_restore`), status, rto_seconds, smoke_check_log, verified_at.

---

## 7. Strategi Pengujian (Testing & Quality Assurance)

* **Unit Tests (`tests/unit`):** Menguji kalkulasi retensi GFS, deteksi anomali ukuran, round-trip enkripsi/dekripsi *Envelope AES-256-GCM*, pemecahan chunk FastCDC, dan sanitasi secret pada log.
* **Integration Tests (`tests/integration`):** Menggunakan `docker-compose.test.yml` berisi container nyata PostgreSQL, MariaDB 11+, MongoDB, Redis, dan MinIO untuk menguji alur penuh *Backup → Encrypt → Safe-Mirror → Verify → Restore*.
* **CI/CD (GitHub Actions):** Lint, type-check, unit test, dan automated build release artifact untuk setiap tag versi.

---

## 8. Roadmap Implementasi Vertikal (Milestones)

Agar proyek selesai dengan rapi dan selalu dalam kondisi *runnable* di setiap tahap:

* **Milestone 1 — Core Foundation & MVP (v1.0):**
  * Setup Monorepo (`core`, `protocol`, `desktop`).
  * SSH Transport + Host Key Pinning + `safeStorage` Async + Atomic `.part` download.
  * Adapter PostgreSQL, MySQL/MariaDB (`mariadb-dump`), Folder/Config, dan Direct S3 SigV4 (+ Auto SSH Tunnel & Safe-Mirror).
  * Envelope AES-256-GCM, retensi lokal, System Tray scheduler + missed-schedule catch-up, Telegram/Discord alert, dan Restore 1-klik.
  * Build `.exe` installer/portable + rilis publik pertama di GitHub.
* **Milestone 2 — Verification & Security Pro (v1.1):**
  * Anomaly Detection Engine, SHA-256 scrubbing, dan Automated Sandbox Restore Drill (Docker lokal + RTO).
  * Recovery Kit, Export/Import profil terenkripsi, `ProxyJump`, dan Least-Privilege Generator.
  * Build macOS/Linux & dukungan bahasa ID/EN.
* **Milestone 3 — Full Enterprise Engine & CLI (v2.0):**
  * Adapter MongoDB (`--oplog`), SQLite (`VACUUM INTO`), Redis/Valkey, dan PaaS Auto-Discovery (Coolify/Dokploy).
  * FastCDC Deduplikasi, Multi-Destination Fan-Out, WORM Object Lock (B2/R2), PITR Timeline, Cross-VPS Migration Wizard, dan `vaultpull-cli`.
  * Dashboard Analytics (Heatmap, Command Palette `Ctrl+K`, PDF Compliance Report).

## 9. Env & Secrets Manager · tambahan v1.0

Operator mengelola konfigurasi per profil VPS, service dan stage (production, staging, local). Snapshot folder tetap berjalan independen. Tidak ada push otomatis dari scheduler.

### Penyimpanan SQLite

| Tabel | Kolom dan aturan |
|---|---|
| env_revisions | service_id FK services, stage, version, created_at UTC, sealed BLOB. Primary key gabungan service_id, stage, version. Versi terbesar menjadi aktif. |
| env_events | id, service_id, stage, version, operation, status, created_at UTC. Jangan simpan value, output proses, atau credential. |

Payload sealed mencakup teks, catatan, dan template. Gunakan envelope AES-256-GCM dengan DEK acak dan KEK scrypt. Ikat identitas service, stage dan versi melalui AAD. Simpan revisi dengan transaksi dan pemeriksaan versi dasar. Rollback menyalin revisi lama ke versi baru tanpa mengubah VPS.

### Editor dan portabilitas

Tampilkan key, pencarian, komentar dan nilai bertopeng. Reveal atau raw mode berakhir setelah 30 detik, saat ganti konteks atau saat jendela kehilangan fokus. Validasi sintaks, tanda kutip, key ganda dan key wajib kosong/hilang dari .env.example sebelum simpan atau push. Ekspor plaintext membutuhkan aksi eksplisit untuk .env, JSON dan YAML environment Compose. Ekspor .env.enc menggunakan passphrase portabel. Jelaskan risiko clipboard dan file plaintext.

### Pull dan push

1. Pull lewat SSH terverifikasi dari path absolut atau Config.Env docker inspect. Tampilkan diff per key terhadap revisi aktif dan tandai perubahan lokal yang belum disimpan. Pull yang diterima menghasilkan versi baru sekalipun isi identik.
2. Sebelum push, baca ulang file tujuan dan tampilkan diff serta target. Minta konfirmasi eksplisit. Tolak perubahan sejak pratinjau, symlink dan input ilegal. Container inspect hanya sumber baca.
3. Kirim data via stdin ke file temporer unik di direktori tujuan, chmod 600, simpan salinan lama privat lalu rename atomik. Bersihkan file temporer jika gagal. Pertahankan owner atau tolak operasi.
4. Bila dipilih, jalankan docker compose up -d atau systemctl restart untuk service terpilih. Laporkan status penulisan dan reload terpisah. Bila reload gagal, tawarkan rollback dan push ulang dengan konfirmasi.

Uji isolasi stage, ciphertext rusak, konflik dua editor, perubahan remote, masking otomatis, kegagalan transfer dan restart. Lihat [task ENV](tasks/env.md).
