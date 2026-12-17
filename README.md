# VaultPull · Windows v0.8.1

Aplikasi desktop lokal untuk backup VPS via SSH (PostgreSQL, MySQL, MariaDB, MongoDB, Docker Volume, Folder), auto-discover service, grouping per project, manajemen `.env` terenkripsi, jadwal otomatis, dan migrasi / restore lintas server.

## Download (Windows x64)

Unduh installer atau versi portable terbaru di halaman **[GitHub Releases](https://github.com/ajisdzalparo/vaultpull/releases/latest)**:

- **Installer (disarankan):** [VaultPull-Setup-0.8.1.exe](https://github.com/ajisdzalparo/vaultpull/releases/download/v0.8.1/VaultPull-Setup-0.8.1.exe)
- **Portable (tanpa instalasi):** [VaultPull-Portable-0.8.1.exe](https://github.com/ajisdzalparo/vaultpull/releases/download/v0.8.1/VaultPull-Portable-0.8.1.exe)

> **Catatan Windows SmartScreen:** Karena build belum ditandatangani sertifikat code-signing komersial, jika muncul peringatan SmartScreen klik **More info → Run anyway**.

## Fitur Utama

- **Pindai dari Server (`Auto-Discover`):** deteksi otomatis container database, Docker volume, systemd, dan file `.env` dari folder `docker-compose`.
- **Project Grouping & Batch Backup:** kelompokkan service per project (misal DB + MinIO volume), backup 1 project sekaligus, dan kelola `Env & Secrets` di level project.
- **Migrasi / Restore Lintas Server:** restore arsip backup `.enc` dari server lama langsung ke server & service tujuan di VPS baru.
- **Retensi & Auto-Bersihkan:** batasi tampilan riwayat (3 terbaru + *Lihat semua*), hapus arsip satuan, bersihkan manual, atau aktifkan auto-clear (sisakan 3 / 5 / 10 / 30 backup terakhir).
- **Keamanan Lokal:** enkripsi AES-256-GCM, rotasi passphrase tanpa re-enkripsi arsip, recovery key sekali pakai, dan dukungan opsional Windows Hello.

## Menjalankan dari Source

Di Windows x64 gunakan Node 26 dan npm. Repositori memiliki konfigurasi workspace pnpm. Instalasi yang sudah diuji menggunakan package-lock.json di root.

```powershell
npm ci
npm start
```

Electron 45.8.1 dipakai untuk safeStorage async. Saat dibuka pertama kali, buat passphrase minimal 12 karakter. Tutup jendela untuk mengunci vault dan menyembunyikan aplikasi ke tray. Pilih Keluar di tray untuk menghentikan aplikasi.

1. Buka Keychain dan simpan akun server atau impor private key beserta passphrase jika diperlukan. Pilih Tambah server, isi alamat dan port, lalu pilih kredensial dan username Linux. Password khusus satu server tetap tersedia. Profil lama yang memakai path file tetap bisa dibuka. Bandingkan fingerprint Test SSH dengan sumber tepercaya sebelum menyetujui.
2. Tambah service. Utility database harus tersedia di host atau container dan sudah dapat login tanpa prompt. Compose berjalan di direktori default sesi SSH. Volume memakai image alpine:3.22 dan Docker daemon di host.
3. Backup menulis file .enc dan metadata di direktori userData Electron. Simpan cadangan folder ini secara utuh saat aplikasi ditutup. Kehilangan vaultpull.db atau passphrase menyebabkan arsip tidak dapat didekripsi. Password SSH terikat pada penyimpanan OS. DPAPI tidak melindungi dari program berbahaya yang berjalan dengan identitas pengguna yang sama.
4. Restore dapat menimpa data. Hanya gunakan target uji terisolasi dan arsip dari sumber tepercaya. Pilih Restore, ketik RESTORE, klik lagi dan periksa target di dialog. Checksum sukses belum membuktikan database dapat dipulihkan.

## Jadwal backup

Jalankan **Test SSH** pada profil server. Saat pertama tersambung, cocokkan fingerprint SHA-256 dengan konsol VPS melalui kanal yang sudah dipercaya. Tombol salin menyalin fingerprint lengkap. Batal, Esc, dan X menutup dialog tanpa menyimpan fingerprint.

Pilih **Jadwal → Atur jadwal** pada service. Pilihan yang sama tersedia di halaman server. Gunakan jam lokal komputer yang menjalankan VaultPull.

- **Interval** menjalankan backup setiap N menit atau jam sejak jam acuan. Contoh, interval 6 jam dengan acuan 01.00 menghasilkan 01.00, 07.00, 13.00 dan 19.00. Saat menyimpan, jadwal dimulai dari slot berikutnya.
- **Harian** menerima sampai 24 waktu berbeda. Gunakan **Tambah jam** untuk pencadangan beberapa kali sehari.
- **Mingguan** menggunakan satu atau beberapa hari dan daftar jam yang sama pada setiap hari terpilih.
- **Nonaktif** menghapus jadwal service tanpa menghapus arsip.

Periksa waktu berikutnya lalu pilih **Simpan jadwal**. Biarkan perangkat menyala dan vault terbuka. Minimize tetap menjalankan scheduler. X menyembunyikan aplikasi ke tray dan mengunci vault. Jika beberapa slot terlewat, scheduler menjalankan satu backup per service setelah vault dibuka kembali. Saat profil sibuk, job berikutnya menunggu. Tes desktop memakai server SSH lokal dan arsip simulasi.

## Tampilan dan Keychain

Gunakan ID / EN di header untuk mengganti bahasa tanpa kehilangan isi form. Header bisa diseret. Tombol tutup menyembunyikan jendela ke tray dan mengunci vault. Overview membaca riwayat lokal. Total data dihitung sebelum enkripsi.

Keychain menyimpan password dan private key di dalam vault setelah diproteksi oleh safeStorage OS. Nama, username default, fingerprint publik dan relasi ke server adalah metadata. Jangan taruh rahasia dalam nama profil atau nama kredensial. Satu kredensial dapat dipakai beberapa profil dengan username berbeda. Untuk mengganti key, tambahkan key baru, pindahkan setiap profil ke key baru, kemudian hapus key lama. Keychain lokal tidak tersinkron dengan Termius.

## Uninstall di Windows

Tunggu semua backup dan restore selesai. Tombol X mengunci vault dan menyembunyikan aplikasi ke tray. Gunakan Keluar atau Quit dari ikon tray untuk menutup proses.

- Installer 0.2.1 menyediakan Uninstall VaultPull di Start Menu dan Hapus instalasi VaultPull di menu tray. Windows juga menyediakan Settings → Apps → Installed apps → VaultPull → Uninstall.
- Untuk instalasi lama di lokasi standar, jalankan `release/VaultPull-Uninstall.exe` dan periksa versi yang ditampilkan sebelum konfirmasi. Update memakai ID aplikasi yang sama sehingga versi lama yang tertimpa tidak punya entri uninstall tersendiri.
- Untuk portable 0.1.0, pilih opsi portable dan arahkan ke file .exe lama. Hanya tiga build lama dengan SHA-256 yang dikenal yang diterima. Alat memindahkan satu file tersebut ke Recycle Bin. Salinan portable lain bisa dihapus langsung melalui File Explorer setelah aplikasi berhenti.
- Data di `%APPDATA%\vaultpull` tetap tersimpan. Jangan hapus direktori tersebut jika masih memerlukan arsip, data profil atau Keychain.

Bangun alat pendamping dengan `npm run uninstaller` di Windows x64 dengan .NET Framework 4.x. Mode pemeriksaan `--check-installed <versi>` dan `--check-portable <file.exe>` hanya memvalidasi target. Kode keluar 0 berarti cocok.

## Env & Secrets

Pilih service dan stage. Simpan .env per revisi. Gunakan Raw untuk format yang sulit diedit di tabel. Parser mendukung satu assignment per baris, komentar dan string berpetik dengan escape JSON untuk kutip ganda. Template .env.example memperlakukan semua key sebagai wajib. Masukkan hanya placeholder. Pindah stage membuang perubahan yang belum disimpan.

Pull menampilkan perbedaan key terhadap revisi lokal. Simpan hasil pull secara eksplisit. Rollback menambah revisi lokal. Push hanya untuk file Linux yang sudah ada dan dimiliki user SSH, maksimum 1 MiB saat pull. Dibutuhkan flock, mktemp, stat, sha256sum, cut dan mv GNU. Periksa diff lalu ketik PUSH. File lama disimpan di sebelah target dengan akhiran .bak acak dan mode 600. Bersihkan salinan lama secara manual sesuai kebijakan server. Docker inspect hanya untuk membaca.

Ekspor .env, JSON dan YAML menghasilkan plaintext. Gunakan .env.enc untuk transfer dengan passphrase terpisah. UI masking membatasi tampilan, nilai tetap ada di memori aplikasi selama editor aktif.

## Verifikasi dan build

```powershell
npm run check
npm run lint
npm test
npm run integration
npm run build
node tests/smoke.mjs
npm run test:desktop
npm run pack
node tests/smoke.mjs release/win-unpacked/VaultPull.exe
```

Tes integrasi menjalankan server SSH loopback dengan payload simulasi. Tes desktop menggunakan profil temporer. CLI awal mendukung `node dist/vaultpull-cli.cjs list <direktori-vault>` dan `verify <direktori-vault> <run-id>` dengan VAULTPULL_PASSWORD pada environment proses. Hindari mencatat passphrase dalam history terminal.

## Status

- [PRD v2.1](docs/prd_vaultpull_v2_0_complete_specification.md)
- [Komponen desktop](apps/desktop/components/README.md)
- [MVP](docs/tasks/v1.0.md) · [Env](docs/tasks/env.md) · [Verifikasi](docs/tasks/v1.1.md) · [Enterprise](docs/tasks/v2.0.md)

Belum ada S3, cron kustom, auto-start OS, notifikasi, penghapusan otomatis berdasarkan GFS, mirror, atau jaminan pemulihan produksi. Tidak ada data yang dikirim ke VPS selama pengujian lokal.
