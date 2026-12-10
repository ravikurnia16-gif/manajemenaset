# API KM Akhir dan Perjalanan Ambulance

Endpoint untuk mendapatkan kilometer akhir (odometer terakhir) dan daftar perjalanan terverifikasi tiap ambulance. Wajib menyertakan token API.

## Autentikasi

Kirim token pada header `Authorization` dengan format `Bearer`:

```
Authorization: Bearer <token>
```

Token diberikan oleh pengelola DEIPED. Simpan di sisi server aplikasi Anda; jangan ditaruh di kode yang berjalan di browser/aplikasi pengguna.

## Endpoint

```
GET /ambulance/vehicles
```

| Parameter query | Keterangan |
|---|---|
| `verified_since` | Opsional, timestamp RFC 3339. Hanya mengirim trip dengan `verified_at` **lebih besar** dari nilai ini jika `verified_after_id` tidak diisi. |
| `limit` | Opsional, bilangan bulat positif; jumlah maksimum trip dari **semua** kendaraan (bukan per kendaraan). Default 500 saat `verified_since` dipakai; nilai di atas 1000 dibatasi menjadi 1000. |
| `verified_after_id` | Opsional, UUID dan wajib disertai `verified_since`. Pakai pasangan nilai dari `next_cursor` untuk melanjutkan halaman: trip dengan timestamp yang sama hanya disertakan jika ID-nya lebih besar. |

- Tanpa ketiga parameter, `data` tetap hanya berisi `vehicles` dan seluruh riwayat trip terverifikasi, termasuk trip lama dengan `verified_at: null`.
- Dengan `limit` atau `verified_since`, trip tanpa `verified_at` tidak disertakan. Semua kendaraan aktif tetap dikirim, meskipun sebagian memiliki `trips: []`.
- Pada mode ini, `data.has_more` menunjukkan apakah masih ada halaman. Jika `true`, `data.next_cursor` berisi `verified_since` dan `verified_after_id`. Jika `false`, `next_cursor` tidak dikirim.
- Respons tidak di-cache, jadi selalu berisi data terbaru.

## Contoh

```bash
curl https://<host>/ambulance/vehicles \
  -H "Authorization: Bearer <token>"
```

Respons `200 OK`:

```json
{
  "status": "success",
  "data": {
    "vehicles": [
      {
        "id": "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b",
        "name": "Ambulance 1",
        "plate_number": "B 1234 XX",
        "last_km": 45210,
        "trips": [
          {
            "id": "9a8b7c6d-1e2f-4a3b-8c9d-0e1f2a3b4c5d",
            "driver_name": "Sopir Contoh",
            "service_type": "antar_pasien",
            "started_at": "2026-11-30T08:15:00+07:00",
            "finished_at": "2026-11-30T10:40:00+07:00",
            "start_km": 45168,
            "end_km": 45210,
            "distance_km": 42,
            "pickup_area": "Kel. Contoh, Kec. Contoh",
            "destination_label": "RS Contoh",
            "destination_area": "Kel. Tujuan, Kec. Tujuan",
            "verified_at": "2026-11-30T13:02:11+07:00"
          }
        ]
      }
    ]
  }
}
```

Bila tidak ada ambulance aktif, `vehicles` berupa array kosong (`[]`). Ambulance yang belum punya perjalanan terverifikasi memiliki `trips` berupa array kosong (`[]`).

## Field kendaraan

| Field | Tipe | Keterangan |
|---|---|---|
| `id` | string (UUID) | ID ambulance |
| `name` | string | Nama ambulance |
| `plate_number` | string | Plat nomor |
| `last_km` | integer | KM akhir (odometer terakhir), dalam kilometer |
| `trips` | array | Perjalanan terverifikasi ambulance ini, dari `verified_at` terlama ke terbaru, lalu `id` menaik untuk waktu yang sama. Nilai `null` berada di akhir pada riwayat lengkap. |

## Field perjalanan (`trips[]`)

| Field | Tipe | Keterangan |
|---|---|---|
| `id` | string (UUID) | ID perjalanan |
| `driver_name` | string / null | Nama saat ini pada akun sopir yang tercatat untuk perjalanan ini. `null` bila akun tidak ditemukan. |
| `service_type` | string | Jenis layanan: `antar_pasien`, `rujukan`, `pulang_rawat`, `jenazah`, atau `lainnya` |
| `started_at` | string (RFC 3339) | Waktu berangkat dari pool |
| `finished_at` | string (RFC 3339) / null | Waktu kembali ke pool |
| `start_km` | integer | KM awal perjalanan |
| `end_km` | integer / null | KM akhir perjalanan |
| `distance_km` | integer / null | Jarak tempuh (`end_km - start_km`) |
| `pickup_area` | string | Kelurahan/kecamatan lokasi jemput (boleh kosong) |
| `destination_label` | string | Nama tujuan, mis. rumah sakit (boleh kosong) |
| `destination_area` | string | Kelurahan/kecamatan tujuan (boleh kosong) |
| `verified_at` | string (RFC 3339) / null | Waktu perjalanan diverifikasi admin |

## Catatan

- Hanya ambulance aktif yang ditampilkan.
- `last_km` dan `trips` hanya dihitung dari perjalanan yang sudah diverifikasi. Perjalanan yang masih berjalan, menunggu verifikasi, ditolak, atau dibatalkan tidak disertakan, sehingga angka ini bisa tertinggal sedikit dari kondisi odometer sebenarnya.
- Ambulance yang belum punya perjalanan terverifikasi menampilkan KM awal saat didaftarkan sebagai `last_km`.
- `last_km` selalu dihitung dari seluruh riwayat terverifikasi, terlepas dari filter, batas, atau halaman `trips`.
- Data pasien/keluarga, keterangan alamat jemput, koordinat, biaya, infaq, catatan, foto, dan detail akun sopir selain nama tidak dikirim.

## Sinkronisasi bertahap

1. Untuk mengimpor riwayat lengkap, panggil `GET /ambulance/vehicles` tanpa parameter. Simpan trip berdasarkan `id` dan catat `verified_at` non-null terbesar dari seluruh kendaraan (bandingkan sebagai waktu, bukan teks).
2. Pada sinkronisasi berikutnya, kirim timestamp lengkap itu sebagai `verified_since` (contoh di bawah). Jika belum ada timestamp non-null, ulangi impor lengkap atau mulai dari waktu awal yang memang ingin dicakup.
3. Jika `has_more: true`, kirim ulang `verified_since` dan `verified_after_id` persis dari `next_cursor`, dengan `limit` yang sama bila ditentukan. Jangan hanya mengirim timestamp terakhir saat masih ada halaman: beberapa trip bisa punya waktu verifikasi yang sama.
4. Setelah `has_more: false`, simpan `verified_at` terbesar dari seluruh halaman sebagai patokan sinkronisasi berikutnya. Jika tidak ada trip baru, pertahankan patokan lama. Simpan patokan hanya setelah semua trip berhasil diproses.

```bash
curl --get 'https://<host>/ambulance/vehicles' \
  -H 'Authorization: Bearer <token>' \
  --data-urlencode 'verified_since=2026-11-30T13:02:11+07:00' \
  --data-urlencode 'limit=200'
```

Urutan pemilihan halaman berlaku lintas kendaraan, meskipun hasil dikelompokkan per kendaraan. Ini bukan feed perubahan atau penghapusan: koreksi yang tidak memajukan `verified_at`, trip yang tidak lagi terverifikasi, serta kendaraan yang menjadi nonaktif tidak dikirim sebagai perubahan tersendiri. Halaman juga bukan snapshot database; bila ada verifikasi serentak yang baru terlihat setelah patokan tersimpan, konsumen yang perlu rekonsiliasi dapat membaca ulang jendela waktu yang tumpang tindih dan melakukan upsert berdasarkan `id`.

## Error

Selain `429`, error di bawah berbentuk `{"status":"error","message":"..."}`. Untuk `429`, respons berbentuk `{"error":"Terlalu banyak permintaan. Silakan coba lagi nanti."}` dan header `Retry-After` memberi perkiraan jeda dalam detik.

| Status | Penyebab |
|---|---|
| `400` | Parameter query tidak valid (mis. timestamp salah, limit tidak positif, atau UUID tanpa timestamp) |
| `401` | Header `Authorization` tidak ada, bukan format `Bearer`, atau token salah |
| `429` | Terlalu banyak request; coba lagi beberapa saat |
| `500` | Kesalahan server |
| `503` | Endpoint belum diaktifkan di server; hubungi pengelola |
