# Dokumentasi API Integrasi Pengadaan Aset (SIKAD Keuangan ↔ SIMAS)

Dokumen ini menjelaskan kontrak API untuk menghubungkan aplikasi **SIKAD Keuangan** dengan modul baru **Pengadaan Aset (SIKAD)** pada aplikasi **SIMAS (Manajemen Aset)** tanpa mengubah modul pengadaan lama (`/api/procurements`).

---

## 1. Alur Integrasi End-to-End

1. **Unit mengajukan pengadaan di SIKAD Keuangan** lalu disetujui di SIKAD.
2. **SIKAD Keuangan mengirim data pengajuan ke SIMAS** melalui `POST /api/sikad-procurements/incoming` dengan menyertakan **`requesterNiy` (NIY pemohon)**.
   - SIMAS mencocokkan `requesterNiy` ke kolom `User.nip` (atau `User.username`) untuk mengidentifikasi pemohon, unit, dan nomor WA secara otomatis.
   - Status di SIMAS: `MASUK_DARI_SIKAD`.
3. **Bidang Sarana mencari & membandingkan vendor di SIMAS**, memilih vendor + harga realisasi, lalu menandai **Sudah Dibeli**.
   - Status di SIMAS: `PENCARIAN_VENDOR` → `MENUNGGU_ACC_NOTA_SIKAD`.
   - SIMAS mengirim notifikasi WhatsApp ke pemohon (berdasarkan NIY) agar Unit mengunggah bukti nota/LPJ di SIKAD Keuangan.
4. **Unit mengunggah bukti nota/LPJ (dan revisi bila ada) di SIKAD Keuangan**, lalu Bagian Keuangan melakukan **ACC Nota** di SIKAD Keuangan.
5. **SIKAD Keuangan mengirim callback ACC Nota ke SIMAS** melalui `POST /api/sikad-procurements/:sikadId/finance-approve` (menyertakan `invoiceUrl`, `purchaseDate`, dan `finalPrice` tiap item).
   - Status di SIMAS: `SIAP_FINALISASI_ASET`.
6. **Bidang Sarana melakukan Finalisasi Aset di SIMAS**: menentukan Kategori, Unit, Ruangan (bisa pecah ruangan/split qty), PIC Aset, status Bisa Dipinjam, jadwal Perawatan Rutin, dan foto fisik.
   - SIMAS men-generate kode aset resmi (`AST.<UNIT>.<KATEGORI>.<TAHUN>.<URUT4>`), menautkan `invoiceUrl` dari SIKAD, dan memindahkan status menjadi `SELESAI_TERCATAT`.

---

## 2. Autentikasi (Server-to-Server)

Semua endpoint eksternal SIKAD menggunakan **API Key** yang dikonfigurasi melalui environment variable server SIMAS:

```env
SIKAD_API_KEY=ganti-dengan-secret-key-produksi
```

> Catatan: Pada mode non-production (`NODE_ENV !== 'production'`), jika `SIKAD_API_KEY` belum diisi di `.env`, nilai fallback lokal adalah `sikad-simas-dev-key`.

Kirimkan API Key pada salah satu header berikut:
- `x-api-key: <SIKAD_API_KEY>` (disarankan)
- `Authorization: Bearer <SIKAD_API_KEY>`

---

## 3. Daftar Endpoint Eksternal SIKAD

### A. Kirim Pengajuan Disetujui dari SIKAD ke Bidang Sarana
- **Method & URL:** `POST /api/sikad-procurements/incoming`
- **Idempotent:** Jika `sikadId` sudah pernah dikirim, server mengembalikan data yang sudah ada dengan `duplicated: true` (HTTP `200`).

#### Request Body (JSON)
```json
{
  "sikadId": "SIKAD-2026-0042",
  "sikadCode": "REQ/KEU/2026/0042",
  "requesterNiy": "2021045",
  "requesterName": "Ahmad Fauzi",
  "unitCode": "SDIT1",
  "unitName": "SD IT 1 Dar el-Iman",
  "title": "Pengadaan AC & Proyektor Kelas 4",
  "type": "ASSET",
  "notes": "Mohon prioritas sebelum awal semester",
  "approvedBy": "Kabag Keuangan SIKAD",
  "approvedAt": "2026-12-09T09:30:00+07:00",
  "items": [
    {
      "sikadItemId": "ITEM-001",
      "name": "AC Split 1 PK Inverter",
      "spec": "Low Watt, lengkap pipa 5m & pemasangan",
      "qty": 2,
      "unit": "unit",
      "estPrice": 4500000,
      "fundingSource": "Yayasan",
      "notes": "Untuk Kelas 4A dan 4B"
    },
    {
      "sikadItemId": "ITEM-002",
      "name": "Proyektor LCD 3600 Lumens",
      "spec": "HDMI, garansi resmi",
      "qty": 1,
      "unit": "unit",
      "estPrice": 6200000,
      "fundingSource": "Yayasan"
    }
  ]
}
```

#### Field Wajib
| Field | Tipe | Wajib | Keterangan |
|---|---|---|---|
| `sikadId` | `string` | Ya | ID unik pengajuan dari SIKAD Keuangan |
| `requesterNiy` | `string` | Ya | NIY pemohon (dicocokkan ke `User.nip` / `User.username` di SIMAS) |
| `items` | `array` | Ya | Minimal 1 item (`name` wajib, `qty` default 1, `estPrice` harga satuan) |
| `title` | `string` | Opsional | Judul pengajuan (fallback ke nama item pertama) |
| `unitCode` / `unitName` | `string` | Opsional | Fallback unit jika NIY belum terdaftar di SIMAS |
| `type` | `string` | Opsional | `"ASSET"` (default) atau `"NON_ASSET"` |

#### Response (`201 Created`)
```json
{
  "success": true,
  "duplicated": false,
  "message": "Pengajuan dari SIKAD berhasil diterima Bidang Sarana.",
  "data": {
    "id": 12,
    "sikadId": "SIKAD-2026-0042",
    "status": "MASUK_DARI_SIKAD",
    "requesterNiy": "2021045",
    "requesterUserId": 18,
    "requesterName": "Ahmad Fauzi",
    "unitName": "SD IT 1 Dar el-Iman"
  }
}
```

---

### B. Callback ACC Bukti Nota dari SIKAD Keuangan
Dipanggil oleh SIKAD Keuangan **setelah Unit mengunggah bukti nota di SIKAD dan Bagian Keuangan menyetujuinya**.

- **Method & URL:** `POST /api/sikad-procurements/:sikadId/finance-approve`

#### Request Body (JSON)
```json
{
  "financeApprovedBy": "Bendahara Yayasan",
  "financeApprovedAt": "2026-12-11T14:20:00+07:00",
  "purchaseDate": "2026-12-10",
  "invoiceUrl": "https://sikad.yayasan.sch.id/storage/nota/SIKAD-2026-0042.pdf",
  "items": [
    {
      "sikadItemId": "ITEM-001",
      "finalPrice": 4350000
    },
    {
      "sikadItemId": "ITEM-002",
      "finalPrice": 6100000
    }
  ]
}
```

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "ACC nota dari SIKAD Keuangan diterima. Pengadaan siap difinalisasi menjadi Aset oleh Sarpras.",
  "data": {
    "id": 12,
    "sikadId": "SIKAD-2026-0042",
    "status": "SIAP_FINALISASI_ASET",
    "invoiceUrl": "https://sikad.yayasan.sch.id/storage/nota/SIKAD-2026-0042.pdf"
  }
}
```

---

### C. Cek Status Pengadaan di SIMAS (Tracking di SIKAD)
- **Method & URL:** `GET /api/sikad-procurements/status/:sikadId`

#### Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "id": 12,
    "sikadId": "SIKAD-2026-0042",
    "status": "SELESAI_TERCATAT",
    "requesterNiy": "2021045",
    "requesterName": "Ahmad Fauzi",
    "unitName": "SD IT 1 Dar el-Iman",
    "purchasedAt": "2026-12-10T10:15:00.000Z",
    "financeApprovedAt": "2026-12-11T07:20:00.000Z",
    "finalizedAt": "2026-12-12T03:40:00.000Z",
    "items": [
      {
        "sikadItemId": "ITEM-001",
        "name": "AC Split 1 PK Inverter",
        "qty": 2,
        "vendorName": "CV Sejuk Abadi",
        "finalPrice": 4350000,
        "finalizedQty": 2,
        "createdAssetIds": [410, 411]
      }
    ]
  }
}
```

---

## 4. Daftar Status (`status`)
| Status | Penanggung Jawab | Keterangan |
|---|---|---|
| `MASUK_DARI_SIKAD` | Bidang Sarana | Pengajuan baru masuk dari SIKAD Keuangan |
| `PENCARIAN_VENDOR` | Bidang Sarana | Sedang survei & perbandingan vendor di SIMAS |
| `MENUNGGU_ACC_NOTA_SIKAD` | Unit & SIKAD Keuangan | Barang sudah dibeli; Unit unggah bukti nota & menunggu ACC di SIKAD |
| `SIAP_FINALISASI_ASET` | Bidang Sarana | Nota sudah di-ACC SIKAD; siap penempatan ruangan & pencatatan aset |
| `SELESAI_TERCATAT` | Selesai | Aset resmi terbentuk di inventaris SIMAS lengkap dengan kode aset |
| `DIBATALKAN` | - | Pengadaan dibatalkan |

---

## 5. Pengujian Lokal (Localhost Simulator)
Pada lingkungan `localhost` (`NODE_ENV !== 'production'` dan database lokal), halaman **Manajemen Aset → Pengadaan (SIKAD)** menampilkan bar **Mode Uji Lokal**:
- **Simulasi Request Masuk SIKAD**: memicu `POST /api/sikad-procurements/dev/simulate-incoming` (bisa pilih NIY user nyata dari database lokal).
- **Simulasi ACC Nota SIKAD**: tampil pada pengadaan berstatus `MENUNGGU_ACC_NOTA_SIKAD` untuk memicu `POST /api/sikad-procurements/:id/dev/simulate-finance-approve`.
