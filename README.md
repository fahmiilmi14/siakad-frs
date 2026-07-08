# ITS FRS Assistant - Chrome Extension & Simulator Sandbox

**ITS FRS Assistant** adalah Chrome Extension yang dirancang untuk membantu mahasiswa melakukan pengambilan kelas Kartu Rencana Studi (FRS) ITS secara otomatis dengan koordinasi dan persetujuan (approval) langsung melalui bot Telegram.

Extension ini bekerja sepenuhnya secara lokal di browser Anda, memanfaatkan sesi login SSO yang sedang aktif di portal Akademik ITS, tanpa memerlukan server VPS luar atau database online (menjamin keamanan data kredensial).

Untuk keperluan demo, pengujian, dan pengembangan offline, proyek ini dilengkapi dengan **Simulator Sandbox** lengkap (Mock Academic Portal & Mock Telegram Bot API).

---

## 🛠️ Struktur File Proyek

```
/siakad-frs/
  ├── manifest.json       # Konfigurasi Chrome Extension Manifest V3
  ├── popup.html          # Dashboard utama Extension (tampilan UI config)
  ├── popup.css           # Styling tampilan modern dark-theme dashboard
  ├── popup.js            # Logika fungsionalitas UI dashboard extension
  ├── background.js       # Service worker background monitor & polling Telegram
  ├── content.js          # Content script scanner DOM halaman portal FRS
  ├── mock-server.js      # Simulator Server Portal FRS & Telegram API lokal
  ├── icons/              # Folder ikon Chrome Extension
  └── README.md           # Dokumentasi Panduan Penggunaan
```

---

## 🚀 Cara Menjalankan Simulator Lokal (Offline Sandbox)

Ikuti langkah-langkah di bawah ini untuk menguji seluruh fitur FRS Assistant tanpa memerlukan koneksi internet atau bot Telegram sungguhan.

### Langkah 1: Jalankan Mock Server
Buka terminal/command prompt di direktori proyek ini, lalu jalankan perintah:
```bash
node mock-server.js
```
Anda akan melihat output terminal seperti ini:
```
======================================================
🚀 MOCK SERVER ITS FRS ASSISTANT BERJALAN
🔗 Portal Admin / Control Panel : http://localhost:3000/control
🔗 Portal FRS (Target)         : http://localhost:3000/list_frs.php
======================================================
```
*   **http://localhost:3000/control**: Adalah halaman admin simulator. Di sini Anda bisa membuka/menutup gerbang FRS, mengeluarkan sesi login (session expire), mengedit sisa kuota kursi kelas, dan melihat simulasi aplikasi chat Telegram.
*   **http://localhost:3000/list_frs.php**: Adalah simulasi website portal FRS Akademik ITS yang nantinya dipantau oleh extension.

### Langkah 2: Pasang Chrome Extension ke Browser
1.  Buka Google Chrome lalu masuk ke halaman manajemen extension di url: `chrome://extensions/`
2.  Aktifkan **Developer mode** di pojok kanan atas halaman.
3.  Klik tombol **Load unpacked** di pojok kiri atas.
4.  Pilih folder proyek `siakad-frs` (folder yang berisi file `manifest.json` ini).
5.  Extension **ITS FRS Assistant** akan berhasil terpasang di Chrome.

---

## 🧪 Skenario Pengujian End-to-End (Simulasi FRS)

Mari uji fungsionalitas extension dari kondisi sebelum FRS dibuka hingga kelas berhasil diambil otomatis.

### 1. Konfigurasi Awal Extension
1.  Klik ikon Extension **ITS FRS Assistant** di toolbar Chrome Anda untuk membuka popup dashboard.
2.  Masuk ke tab **Konfigurasi MK**:
    *   Tambahkan mata kuliah yang ingin Anda pantau. Contoh:
        *   Kode: `IF184301`, Nama: `Struktur Data`
        *   Kode: `IF184302`, Nama: `Basis Data`
3.  Masuk ke tab **Telegram**:
    *   Masukkan Bot Token: `mock` (atau isi asal karena server lokal tidak memvalidasi format token asli).
    *   Masukkan Chat ID Pengguna: `12345` (atau isi asal).
    *   Ubah kolom **Telegram API Endpoint (Opsional)** menjadi: `http://localhost:3000/api/telegram` (ini mengarahkan request ke simulator Telegram lokal).
    *   Klik **Simpan Pengaturan**.
4.  Kembali ke tab **Dashboard**:
    *   Pastikan URL Target FRS bernilai `http://localhost:3000/list_frs.php`
    *   Klik **Mulai Monitoring**.
    *   Badge di bagian atas akan berubah menjadi **Monitoring Aktif** (berwarna hijau dengan titik berkedip).

### 2. Memantau Kondisi "Sebelum FRS Dibuka" (Masa FRS Belum Aktif)
1.  Buka halaman **Control Panel Simulator** di: `http://localhost:3000/control`. Pastikan setingan FRS dalam keadaan **Matikan FRS (Tutup)**.
2.  Buka tab popup extension, Anda akan melihat log konsol extension tertulis:
    *   `[SYSTEM] Monitoring diaktifkan ke http://localhost:3000/list_frs.php`
    *   `[INFO] Masa FRS belum dibuka. Menunggu...`
    *   `[INFO] Menyegarkan tab monitoring...`
    *   (Extension terus melakukan refresh tab FRS di background setiap 5 detik sekali, menunggu FRS dibuka tanpa mengganggu tab aktif Anda).

### 3. FRS Dibuka & Pemilihan Kelas via Telegram
1.  Di halaman **Control Panel Simulator** (`http://localhost:3000/control`), klik tombol **Aktifkan FRS (Buka)**.
2.  Pada refresh berikutnya (maksimal 5 detik), extension akan mendeteksi kelas yang ditawarkan dan membaca kuota sisa kursi masing-masing kelas.
3.  Extension mendeteksi kecocokan dengan mata kuliah `Struktur Data` dan `Basis Data` pilihan Anda, lalu mengirimkan daftar pilihan kelas ke Telegram Anda.
4.  Lihat sisi kanan halaman **Control Panel Simulator** (**Mock Telegram App**), pesan chat baru dari Bot telah masuk berisi daftar kelas beserta statusnya (🟢 Tersedia / 🔴 Penuh).
5.  Simulasikan memilih kelas di chat Telegram tersebut:
    *   Klik tombol inline `⬜ 🟢 Struktur Data - A` untuk memilihnya (tanda akan berubah menjadi `✅` dan status pesan Telegram ter-update).
    *   Klik tombol inline `⬜ 🟢 Basis Data - C` untuk memilihnya.
    *   (Anda bebas memilih kelas mana yang ingin diambil, tombol kelas yang kuotanya penuh `🔴` tetap bisa dipilih namun sistem akan mendeteksi penolakan jika dicoba).

### 4. Eksekusi "Ambil Semua" & Notifikasi Hasil
1.  Setelah memilih kelas di Chat Telegram Simulator, klik tombol **🚀 Ambil Semua Kelas Terpilih** di bawah pesan chat tersebut.
2.  Extension menerima perintah tersebut dan mulai mengeksekusi pengambilan kelas secara otomatis dan berurutan (sekuensial):
    *   Extension menginstruksikan content script untuk mengeklik tombol **Ambil** pada *Struktur Data Kelas A*.
    *   Halaman memproses pendaftaran. Server mock merespon sukses dan mencatat pendaftaran.
    *   Extension mendeteksi pemuatan ulang halaman, mengecek hasil pendaftaran, lalu lanjut mengeksekusi klik tombol **Ambil** pada *Basis Data Kelas C*.
    *   Setelah semua selesai, bot Telegram simulator akan menerima pesan laporan akhir:
        *   `Struktur Data - Kelas A` -> **Status: BERHASIL**
        *   `Basis Data - Kelas C` -> **Status: BERHASIL**
3.  Extension otomatis mematikan monitoring setelah selesai untuk keamanan (`Monitoring Mati`).
4.  Buka portal FRS di `http://localhost:3000/list_frs.php` untuk memverifikasi. Tombol ambil pada kelas yang berhasil diambil telah berubah menjadi hijau dengan teks `Sudah Diambil`.

---

## 🛡️ Penanganan Error (Error Handling)

Simulator ini mendukung skenario pengujian penanganan error:
1.  **Sesi Login Expired**: Pada control panel simulator, klik **Sesi Habis**. Extension akan mendeteksi kondisi session expired pada reload berikutnya, menghentikan monitoring, dan mengirim notifikasi peringatan `"Sesi login Akademik ITS Anda habis!"` ke Telegram.
2.  **Kelas Penuh (Kuota 0)**: Di tabel kapasitas control panel, ubah Terisi untuk `Struktur Data Kelas A` menjadi `40` (sama dengan kuota). Saat Anda mencoba mengeklik ambil via Telegram, sistem akan memproses namun melaporkan hasil **GAGAL** karena kelas penuh.
