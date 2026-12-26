# Security Specification — Otautau Hotel POS & Ordering

## 1. Data Invariants
1. Every document across `staff`, `tables`, `tabs`, `payments`, `vouchers`, `printers`, `printJobs`, and `settings` carries an immutable `ownerId` matching `request.auth.uid` on creation.
2. Only verified emails (`request.auth.token.email_verified == true`) are permitted to read/write staff, sales, voucher, printer, and settings data.
3. The owner account (`otautau2023@gmail.com` with `email_verified == true`) or a UID present in `/admins/{uid}` holds administrator authority.
4. Gift voucher records must always have `gstChargedAtSale == 0` to enforce NZ GST Act 1985 compliance on face-value monetary vouchers.
5. Paid or voided order tabs are terminally locked from non-admin modification.
6. Payment records are append-only by staff and immutable after creation (only Admin can void/correct).
7. All document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars) and all strings and lists enforce explicit `.size()` bounds.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unverified Admin Email Spoof**: Write `/staff/s1` with `email: "otautau2023@gmail.com"` and `email_verified: false` -> `PERMISSION_DENIED`.
2. **Self-Assigned Admin Escalation**: Non-admin creates `/admins/{ownUid}` -> `PERMISSION_DENIED`.
3. **Shadow Ghost Field on Tab**: Create `/tabs/t1` with extra key `isPaidOverride: true` -> `PERMISSION_DENIED`.
4. **Non-Zero GST on Voucher Sale**: Create `/vouchers/v1` with `gstChargedAtSale: 15` -> `PERMISSION_DENIED`.
5. **OwnerId Spoofing on Create**: User `alice` creates `/payments/p1` with `ownerId: "bob"` -> `PERMISSION_DENIED`.
6. **Mutating Immutable OwnerId**: Update `/tabs/t1` changing `ownerId` -> `PERMISSION_DENIED`.
7. **ID Poisoning Attack**: Create `/tables/` with 500-char ID or slashes -> `PERMISSION_DENIED`.
8. **Unbounded Array Injection**: Create `/tabs/t1` with 150 items (`> 100` limit) -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Create `/payments/p1` with `createdAt` in the past instead of `request.time` -> `PERMISSION_DENIED`.
10. **Terminal State Bypass**: Non-admin updates `/tabs/t1` where `existing().status == 'paid'` -> `PERMISSION_DENIED`.
11. **Value Poisoning on Payment**: Update `/payments/p1` setting `gstInclusive: "free"` -> `PERMISSION_DENIED`.
12. **Blanket Unauthenticated Read**: Unauthenticated client lists `/staff` or `/payments` -> `PERMISSION_DENIED`.
