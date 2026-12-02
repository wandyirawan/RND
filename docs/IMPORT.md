# Import procurement (CSV / .xlsx)

Importer satu arah: spreadsheet → tabel `procurement_items`. Dua mode:

- **Canonical (strict)** — format resmi RND (sheet `Procurement` atau CSV dengan header canonical). Sel rusak = pesan error per sel (baris + kolom), exit code 1.
- **Toleran** — sheet lama gaya Google Sheet (mis. tab `Rekap`): alias kolom otomatis, serial Excel, qty nyempil (`2Kg`), harga berformat (`Rp413,293`), baris placeholder/kosong di-skip dengan laporan.

`exceljs` dipakai untuk .xlsx; CSV pakai parser kecil sendiri (quoted field + newline di dalam quotes).

## Pemakaian

```sh
bun run import data.xlsx        # atau file.csv
bun run template                # generate fixtures/template.xlsx (arg = path lain)
```

## Format canonical — sheet `Procurement`

Header baris 1, data mulai baris 2, tanpa merged cell di area data:

| Kolom | Tipe | Wajib | Catatan |
|---|---|---|---|
| `date` | tanggal Excel | — | tanggal order |
| `item` | teks | ✅ | boleh multiline; baris 1 = nama, sisanya masuk `deskripsi` |
| `kategori` | teks | ✅ | |
| `vendor` | teks | — | |
| `qty` | angka | — | angka saja; `2Kg` tetap ditolong (qty 2 + satuan Kg) |
| `satuan` | teks | — | Kg/Pcs/Meter — terpisah dari qty |
| `harga` | angka | — | rupiah polos, **harga satuan** (tanpa Rp/titik) |
| `total` | angka | — | kosong/0 → dihitung `harga × qty` |
| `payment` | teks | — | referensi bukti (nama file/ID) |
| `done` | Yes/No | — | kosong = No; ada data validation Yes/No di template |
| `due_date` | tanggal Excel | — | |
| `remarks` | teks | — | |

Aturan strict canonical: sel wajib kosong (`item`, `kategori`) atau nilai
tanggal/angka/done yang tidak terbaca → **hard error** dengan pesan
`baris N kolom "x": ...`, baris itu tidak masuk, exit code 1.

## Mode toleran — sheet lama (`Rekap`)

Dipilih otomatis kalau .xlsx tidak punya sheet `Procurement` (CSV canonical
header tetap canonical). Sheet dipilih: `Rekap` dulu, kalau nggak ada → sheet
pertama yang headernya dikenali (mulai dari baris 1–20, jadi header boleh
tidak di baris 1, mis. ada judul di atas).

### Mapping alias kolom

| Header sheet asli | Field | Catatan |
|---|---|---|
| `Date` / `Tanggal` | `date` | serial Excel / Date → ISO `YYYY-MM-DD` |
| `Item` | `item` | multiline → nama + `deskripsi` |
| `Jenis` / `Kategori` | `kategori` | |
| `Detail Vendor` / `Vendor` / `Supplier` | `vendor` | |
| `Due Date` / `Deadline` | `due_date` | hasil formula (cached result) ikut dibaca |
| `Qty` / `Quantity` | `qty` | `2Kg`/`2 Kg` → qty `2` + satuan `Kg` |
| `Price` / `Harga` | `harga` | `192647.0`, `Rp413,293`, `413.293` → integer rupiah |
| `Total` | `total` | kosong/0/formula tanpa hasil → `harga × qty` |
| `Payment` | `payment` | hyperlink → teks tampilannya (nama file bukti) |
| `Done (Yes or No)` / `Done` | `done` | `Yes/yes/1` → true, `no/NO/kosong` → false |
| `Remarks` / `Catatan` | `remarks` | |

Baris yang di-skip (tetap dilaporkan, bukan error):

- **baris kosong** — item kosong (termasuk 900-an baris formula sisa template)
- **placeholder** — item pola `Item 3` / `Task 2` / `Product 1` (sisa template lama)

### Heuristik angka (konteks lokal, disengaja)

- Grup pemisah 3 digit (`413,293`, `413.293`, `1.234.567,89`) = pemisah ribuan.
- Grup ≤ 2 digit (`12,5`, `192647.0`) = desimal.
- Hasil akhir selalu dibulatkan ke **integer rupiah** (tanpa desimal).

## Schema DB & idempotensi

Kolom sesuai desain (satu sumber: `src/schema.sql`):

```
procurement_items(id, date, item, kategori, deskripsi, vendor, qty, satuan,
                  harga, total, payment, done, due_date, remarks, timestamps)
```

- `item` = baris pertama nama; `deskripsi` = isi multiline lengkap.
- DB lama dari scaffold #1 di-upgrade otomatis saat boot (`ALTER TABLE ADD
  COLUMN` idempotent di `src/db.ts`; kolom legacy `notes` dibiarkan).
- **Upsert idempoten by `(item, vendor, date)`** — import ulang file yang sama
  tidak bikin duplikat, baris lama di-update (`updated`), bukan di-insert.
  Index unik `idx_procurement_key` menjamin level DB.

## Contoh keluaran

```text
$ bun run import rekap.xlsx
📄 rekap.xlsx — sheet "Rekap" (mode toleran, header baris 4)
✅ 3 inserted, 0 updated, 994 skipped, 0 error
   ⏭  1× skip — tanpa item
   ⏭  993× skip — baris kosong
   · baris 8: tanpa item
   ...
```

Exit code: `0` sukses, `1` kalau ada hard error (canonical), `2` salah pemakaian.
