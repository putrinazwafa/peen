# 🌸 Student OS — Dashboard Kuliah Pribadi

Aplikasi web pribadi untuk mengelola **Jadwal Kuliah**, **To-Do List & Prioritas Deadline**, **Arsip Materi Perkuliahan (Google Drive & Catatan)**, serta **Study Buddy AI** (Ringkasan, Flashcard 3D Flip, Mini Quiz) yang terintegrasi penuh dengan **Supabase**, **Gemini API (Multimodal)**, **Telegram Bot**, dan **Vercel Cron Jobs**.

---

## ✨ 3 Tab & Tema Unik
1. **Tab 1 — Dashboard Home** *(Pink Pastel + Motif Bunga Halus)*:
   - Jadwal Kuliah lengkap (Hari, Jam, MK, Ruang, Dosen) + CRUD + sinkronisasi otomatis via Foreign Key + **Reset Semester** dengan konfirmasi ganda.
   - To-Do List terhubung dropdown MK.
   - Daftar Deadline otomatis terurut dari terdekat + badge prioritas **Kerjakan Hari Ini / H-1 / Mendesak**.
2. **Tab 2 — Materi Perkuliahan** *(Cream Hangat + Motif Love Coklat)*:
   - Kartu MK otomatis sinkron dari Tab 1.
   - Klik MK untuk melihat materi, catatan, tanggal masuk, dan tombol buka Google Drive/link.
   - Menerima input otomatis dari Telegram (`/materi`) maupun manual dari web.
3. **Tab 3 — Study Buddy AI** *(Biru Langit Pastel + Motif Awan)*:
   - Menerima foto papan tulis, screenshot materi, atau copy-paste teks panjang dari Telegram (`/study`) maupun web.
   - Diolah Gemini API menjadi 3 mode interaktif: **Ringkasan Inti**, **Flashcard Interaktif (Flip + Hafal/Ulangi)**, dan **Mini Quiz + Skor & Penjelasan**.

---

## 🚀 Langkah Setup & Deploy

### 1. Setup Database Supabase
1. Buat project baru di [Supabase](https://supabase.com).
2. Buka **SQL Editor → New Query**, salin seluruh isi file `supabase/schema.sql`, lalu klik **Run**.
3. Ambil `Project URL` dan `service_role` key dari **Project Settings → API**.

### 2. Setup Environment Variables
Salin `.env.example` menjadi `.env.local` (untuk lokal) dan masukkan semua variabel yang sama di **Vercel → Project Settings → Environment Variables**:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
TELEGRAM_BOT_TOKEN=1234567890:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TELEGRAM_CHAT_ID=123456789
TELEGRAM_WEBHOOK_SECRET=string_rahasia_acak_minimal_24_karakter
GEMINI_API_KEY=AIzaSyxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
GEMINI_MODEL=gemini-2.5-flash
CRON_SECRET=cron_secret_acak_yang_kuat
APP_TIMEZONE=Asia/Jakarta
```

> **Cara mendapatkan kredensial:**
> - `TELEGRAM_BOT_TOKEN`: chat `@BotFather` → `/newbot`.
> - `TELEGRAM_CHAT_ID`: chat `@userinfobot` → salin angka `Id`.
> - `GEMINI_API_KEY`: buat gratis di [Google AI Studio](https://aistudio.google.com/apikey).

### 3. Jalankan Lokal (Opsional)
Pastikan Node.js 20+ sudah terpasang:
```bash
npm install
npm run dev
```

### 4. Deploy ke GitHub & Vercel
1. Push repository ini ke **GitHub**.
2. Import repository di [Vercel](https://vercel.com), masukkan seluruh Environment Variables di atas, lalu klik **Deploy**.
3. **Vercel Cron Job** di `vercel.json` otomatis aktif menjalankan `/api/cron/reminder` setiap hari pukul **00:00 UTC (07:00 WIB)**.

### 5. Daftarkan Webhook Telegram (Setelah Deploy Vercel)
Ganti `<TELEGRAM_BOT_TOKEN>`, `<DOMAIN_VERCEL_ANDA>`, dan `<TELEGRAM_WEBHOOK_SECRET>`, lalu jalankan di browser atau terminal:

```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://<DOMAIN_VERCEL_ANDA>/api/telegram/webhook",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>"
  }'
```

Cek status webhook:
```bash
curl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/getWebhookInfo"
```

---

## 🤖 Daftar Perintah Bot Telegram
- `/help` — Menampilkan panduan perintah bot.
- `/materi [Nama/Kode MK] | [Judul Materi] | [Link Google Drive atau Catatan]` — Simpan materi otomatis ke Tab 2.
- `/study [teks materi]` — Olah teks panjang menjadi Ringkasan, Flashcard, dan Quiz di Tab 3.
- *(Kirim Foto Papan Tulis / Screenshot)* dengan caption `/study [Judul Topik]` — Olah gambar menggunakan Gemini Multimodal ke Tab 3.
- `/deadline` — Cek daftar deadline aktif kapan saja.
- `/jadwal` — Cek jadwal kuliah semester ini.
