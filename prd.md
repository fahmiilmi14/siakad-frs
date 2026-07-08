# Product Requirement Document (PRD)
# ITS FRS Assistant

## 1. Overview

ITS FRS Assistant adalah Chrome Extension yang membantu mahasiswa melakukan pengambilan mata kuliah saat FRS dibuka.

Extension bekerja menggunakan sesi login SSO yang sudah aktif di browser, sehingga tidak memerlukan VPS maupun server khusus.

Telegram digunakan sebagai media notifikasi dan persetujuan (approval) sebelum pengambilan kelas dilakukan.

---

# 2. Goals

- Mengurangi waktu memilih kelas saat FRS dibuka.
- Menghindari kehilangan kelas karena terlambat memilih.
- Memungkinkan pengguna memilih mata kuliah terlebih dahulu sebelum hari FRS.
- Memberikan kontrol penuh kepada pengguna sebelum proses pengambilan kelas dijalankan.

---

# 3. User Flow

## H-1

1. Login ke Akademik ITS.
2. Buka Extension.
3. Pilih semester.
4. Pilih mata kuliah yang ingin diambil.
5. Simpan konfigurasi.

---

## Hari H

1. Login SSO.
2. Extension membuka halaman list_frs.php.
3. Extension melakukan monitoring secara berkala.
4. Saat FRS dibuka, extension membaca seluruh kelas yang tersedia.
5. Telegram mengirim daftar kelas yang tersedia.
6. User memilih kelas melalui Telegram.
7. User menekan tombol **Ambil Semua**.
8. Extension mengambil seluruh kelas secara otomatis.
9. Telegram mengirim laporan hasil.

---

# 4. Core Features

## Setup Mata Kuliah

- Pilih semester.
- Pilih mata kuliah.
- Simpan konfigurasi.
- Edit konfigurasi.
- Hapus konfigurasi.

---

## Monitoring

- Membuka tab monitoring.
- Refresh otomatis.
- Tidak mengganggu tab pengguna.
- Menggunakan sesi login yang sama.

---

## Parser

Mengambil informasi:

- Mata kuliah
- Kelas
- Kuota
- Sisa kursi
- Tombol Ambil
- Status kelas

---

## Telegram

Mengirim informasi:

- Mata kuliah
- Seluruh kelas yang tersedia
- Status kuota

Contoh:

Struktur Data

🟢 A
🟢 B
🔴 C

Basis Data

🟢 A
🔴 B
🟢 C

---

## Approval

User memilih kelas melalui Telegram.

Setelah semua dipilih:

🚀 Ambil Semua

Extension akan:

- mengambil kelas pertama
- konfirmasi
- lanjut ke kelas berikutnya
- selesai

---

## Notification

Telegram mengirim:

- Berhasil
- Gagal
- Kelas penuh
- Session habis
- FRS belum dibuka

---

# 5. Non Functional Requirements

- Chrome Manifest V3
- Tidak membutuhkan VPS
- Tidak membutuhkan database online
- Menggunakan chrome.storage.local
- Semua proses berjalan lokal
- Tidak me-refresh tab aktif pengguna

---

# 6. Error Handling

- Session expired
- Internet terputus
- Telegram gagal
- Kelas penuh
- Mata kuliah tidak ditemukan
- Tab monitoring tertutup

Semua error harus ditampilkan dengan pesan yang jelas.

---

# 7. Acceptance Criteria

Project dianggap selesai apabila:

- Setup mata kuliah berjalan.
- Monitoring berjalan otomatis.
- Parser membaca seluruh kelas dengan benar.
- Telegram menampilkan pilihan kelas.
- User dapat memilih kelas.
- Tombol "Ambil Semua" berhasil mengambil seluruh kelas yang dipilih.
- Telegram mengirim laporan akhir.
- Tidak terjadi duplicate click.
- Tidak mengganggu aktivitas pengguna di tab lain.

---

# 8. Future Features

- Prioritas kelas
- Prioritas dosen
- Anti bentrok jadwal
- Export konfigurasi
- Import konfigurasi
- Riwayat pengambilan FRS
- Statistik keberhasilan