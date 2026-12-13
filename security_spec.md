# Security Specification — SIPANDA SKPD

## 1. Data Invariants & Access Boundaries
1. **Authenticated & Verified Only**: Seluruh akses ke database Firestore mewajibkan pengguna login terverifikasi (`request.auth != null && request.auth.token.email_verified == true`).
2. **Isolasi Data BPP (Bendahara Pengeluaran Pembantu)**: Pengguna dengan peran `BPP` hanya dapat membaca dan membuat/mengubah transaksi, pemotongan pajak, serta penyetoran pajak pada sub kegiatan yang ditugaskan kepadanya (`treasurerUid == request.auth.uid`), dan dilarang keras mengubah master anggaran, tahun anggaran, atau penugasan pejabat.
3. **Integritas Transaksi Terkunci**: Transaksi dengan status terminal `DIBATALKAN` atau `DIKUNCI` tidak dapat diubah oleh pengguna non-Admin (`existing().status != 'DIKUNCI' && existing().status != 'DIBATALKAN'`).
4. **Perlindungan PII Pengguna**: Koleksi `/users/{uid}` dan `/user_invites/{inviteId}` hanya dapat dibaca oleh pemilik akun sendiri atau Administrator. Pengguna biasa tidak boleh mengubah `role` atau `isActive` pada dokumen `/users/{uid}` miliknya sendiri.
5. **Batas Ukuran & Anti-Shadow Field**: Seluruh dokumen wajib lolos helper validasi `isValid[Entity](incoming())` dengan `keys().hasAll(...)`, `keys().hasOnly(...)`, tipe data ketat, serta batas panjang string (`size() <= MAX`).

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Membaca `/transactions/tx1` tanpa token auth (`request.auth == null`).
2. **Unverified Email Admin Spoof**: Menulis `/organizations/bkpsdm` dengan email admin tetapi `email_verified == false`.
3. **Self-Privilege Escalation**: Pengguna BPP mengirim `update` pada `/users/{uid}` miliknya untuk mengubah `role` menjadi `'ADMIN'`.
4. **Shadow Field Injection**: Mengirim `create` pada `/transactions/tx99` dengan field ekstra `isApprovedBySystem: true`.
5. **ID Poisoning (1.5KB ID)**: Membuat dokumen `/activities/<1500-char-id>` untuk melewati batas ID.
6. **Cross-BPP Data Exfiltration**: Pengguna BPP-1 mencoba `get` atau `list` transaksi milik BPP-2 (`treasurerUid != request.auth.uid`).
7. **Unauthorized Budget Mutation by BPP**: Pengguna BPP mencoba membuat atau mengubah dokumen pada `/budget_accounts` atau `/budget_changes`.
8. **Locked Transaction Tampering**: Pengguna non-Admin mencoba mengubah `grossAmount` transaksi berstatus `DIKUNCI`.
9. **Negative Amount Poisoning**: Mengirim `grossAmount: -500000` atau `taxAmount: -1000` pada transaksi/pajak.
10. **String Overflow (DoW)**: Mengirim `description` sepanjang 50.000 karakter ke `/transactions`.
11. **Orphaned Transaction Creation**: Membuat transaksi dengan `createdByUid` milik UID pengguna lain (spoofing `createdByUid`).
12. **Audit Log Tampering**: Pengguna mencoba menghapus atau mengubah dokumen di `/audit_logs`.
