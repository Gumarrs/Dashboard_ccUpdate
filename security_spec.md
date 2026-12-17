# Security Specification — VeriCost Cost Control

## 1. Data Invariants

1. **Workspace Ownership**: Every document in `deliveryNotes`, `anomalies`, `findings`, and `analystRecaps` has an immutable `ownerId` strictly equal to `request.auth.uid`. Users can only read, list, create, update, or delete their own documents (plus verified admin override).
2. **Relational Integrity**: Neither an `Anomaly` nor a `Finding` can be created unless `deliveryNoteId` points to an existing `deliveryNotes/{deliveryNoteId}` document owned by `request.auth.uid`.
3. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
4. **Strict Keys & Types**: Every entity enforces `hasAll` and `hasOnly` on create, strict `.size()` bounds on every string and array, enum validation, and `isValidId()` on single-document operations.
5. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time` on create; `createdAt` is immutable and `updatedAt == request.time` on update.
6. **Terminal State Locking**:
   - `deliveryNotes`: Once `status == 'Ditolak'`, non-admin updates are blocked.
   - `anomalies`: Once `status` reaches `'Eskalasi'` or `'Diabaikan'`, non-admin updates are blocked.
   - `findings`: Once `status == 'Selesai'`, non-admin updates are blocked.
7. **Admin Escalation Prevention**: The `admins` collection is strictly read-only for the user's own UID check and completely closed to client writes.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Identity Spoofing (DeliveryNote Create)**: Setting `ownerId: "victim-uid"` while authenticated as `"attacker-uid"`. -> Expected: `PERMISSION_DENIED`.
2. **Shadow Field Injection (DeliveryNote Create)**: Adding extra ghost field `isApproved: true`. -> Expected: `PERMISSION_DENIED`.
3. **Orphaned Anomaly Creation**: Creating an `Anomaly` with a non-existent `deliveryNoteId: "non-existent-id"`. -> Expected: `PERMISSION_DENIED`.
4. **Cross-Tenant Anomaly Link**: Creating an `Anomaly` referencing another user's `deliveryNoteId`. -> Expected: `PERMISSION_DENIED`.
5. **ID Poisoning**: Creating a document with an oversized/invalid ID (`"../admin;drop"` or 200-char string). -> Expected: `PERMISSION_DENIED`.
6. **String Resource Exhaustion**: Writing a 5,000-char string into `sjNumber` (max 64). -> Expected: `PERMISSION_DENIED`.
7. **Client Timestamp Forgery**: Creating a document with a backdated `createdAt` instead of `serverTimestamp()`. -> Expected: `PERMISSION_DENIED`.
8. **Immutable Owner Tampering**: Updating `ownerId` or `createdAt` on an existing `Finding`. -> Expected: `PERMISSION_DENIED`.
9. **Terminal State Bypass (Finding)**: Updating a `Finding` whose existing `status` is `'Selesai'` as a non-admin. -> Expected: `PERMISSION_DENIED`.
10. **Value Poisoning on Update**: Updating allowed key `status` on `DeliveryNote` with a boolean `true` or invalid enum `"Hacked"`. -> Expected: `PERMISSION_DENIED`.
11. **Unverified Email Spoofing**: Writing or claiming admin email with `email_verified: false`. -> Expected: `PERMISSION_DENIED`.
12. **Array Overflow (AnalystRecap)**: Submitting `keyRisks` with 25 items (max 8) or non-string element `[12345]`. -> Expected: `PERMISSION_DENIED`.
