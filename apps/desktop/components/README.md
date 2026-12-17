# Komponen desktop

Gunakan komponen dari `./components/base` untuk halaman React. Setiap kontrol menerima properti HTML asli, termasuk label aksesibilitas, ref, validasi dan event.

| Komponen                       | Pemakaian                                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Button                         | Aksi biasa memakai type button. Beri type submit hanya untuk pengiriman form. Variant tersedia untuk default, primary, link dan danger. |
| Field, Input, Select, Textarea | Pasangkan label dan kontrol. Gunakan htmlFor dan id saat keduanya terpisah.                                                             |
| PasswordField                  | Menerima label, name dan atribut input. Menyembunyikan nilai kembali setelah 30 detik atau ketika jendela kehilangan fokus.             |
| Panel, FormPanel               | Kontainer konten dan formulir.                                                                                                          |
| Toolbar, StatCard              | Baris judul dan aksi, serta ringkasan metrik.                                                                                           |
| StatusMessage                  | Pesan nonmodal dengan pengumuman untuk pembaca layar.                                                                                   |
| TitleBar.tsx                   | Header aplikasi, pemilih bahasa dan kontrol jendela melalui preload.                                                                    |

Gunakan variabel di base.css untuk warna, ukuran kontrol, radius dan jarak. Aturan khusus halaman ada di ui.css. Simpan terjemahan di i18n.ts dan gunakan t() hanya untuk teks antarmuka. Jangan menerjemahkan nama server, kredensial atau nilai data pengguna.
