# SmartHR Manager — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants & Master Source of Truth

1. **Master Gate (`/workspaces/{workspaceId}`)**: Every HR subcollection (`employees`, `employeePrivate`, `attendanceLogs`, `leaveRequests`, `benefits`, `jobPositions`, `applicants`, `announcements`, `notifications`) belongs to a parent `/workspaces/{workspaceId}` document. Subcollection reads and writes MUST verify parent ownership via `get(/databases/$(database)/documents/workspaces/$(workspaceId)).data.ownerId == request.auth.uid` (or `isAdmin()`).
2. **PII Isolation (PDPA Split Collection)**:
   - User emails live in `/users/{userId}/private/{docId}` (never on `/users/{userId}`).
   - Employee sensitive fields (`email`, `phone`, `nationalId`, `nationalIdMasked`, `bankAccountMasked`, `baseSalary`, `allowance`, `otPay`, `socialSecurity`, `pvdDeduction`, `taxDeduction`) live in `/workspaces/{workspaceId}/employeePrivate/{employeeId}`, separated from `/workspaces/{workspaceId}/employees/{employeeId}`.
   - Candidate PII (`/workspaces/{workspaceId}/applicants/{applicantId}`) is restricted strictly to the workspace owner or verified admin.
3. **Verified Identity & Zero Self-Assigned Privilege**:
   - All client writes require `request.auth != null && request.auth.token.email_verified == true`.
   - `/admins/{userId}` is read-only from client SDKs; users cannot promote themselves.
   - `/users/{userId}` self-creation enforces `role == 'employee'` and blocks non-admin modification of `role`.
4. **Atomicity & Referential Integrity**:
   - Creating an `Applicant` in `/workspaces/{workspaceId}/applicants/{applicantId}` requires `existsAfter(/databases/$(database)/documents/workspaces/$(workspaceId)/jobPositions/$(incoming().jobId))` so no orphaned applicant records can exist.
   - Creating `EmployeePrivate` requires `existsAfter(/databases/$(database)/documents/workspaces/$(workspaceId)/employees/$(employeeId))`.
5. **Terminal State Locking**:
   - Once a `LeaveRequest` reaches `'อนุมัติแล้ว'` or `'ไม่อนุมัติ'`, non-admin updates are permanently rejected.
6. **Temporal Integrity & Immutability**:
   - `createdAt == request.time` on create; `createdAt == existing().createdAt` and `updatedAt == request.time` on update.
   - `ownerId`, `workspaceId`, and `id` are immutable after creation.
7. **Secure List Queries & Path Hardening**:
   - No blanket `allow list: if isSignedIn();`. Every `allow list` validates `resource.data.ownerId == request.auth.uid || isAdmin()`.
   - Single-document paths (`get`, `create`, `update`, `delete`) validate IDs with `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)

| # | Attack Vector | Target Path | Malicious Payload / Condition |
|---|---|---|---|
| 1 | **Unauthenticated Write** | `/workspaces/uid1/applicants/APP-1` | `auth: null`, valid applicant payload |
| 2 | **Unverified Email Spoofing Admin** | `/workspaces/otherUid/employees/EMP-001` | `auth: { uid: "attacker", token: { email: "chisanuphong2020@gmail.com", email_verified: false } }` |
| 3 | **Self-Assigned Admin Role** | `/users/attacker` | `{ uid: "attacker", displayName: "Eve", role: "hr", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }` |
| 4 | **Shadow Field Injection** | `/workspaces/uid1/announcements/ANN-99` | Valid announcement + `{ isVerified: true, extraShadow: "hack" }` |
| 5 | **Cross-Tenant PII Read** | `/workspaces/victimUid/employeePrivate/EMP-001` | `get` by authenticated user `attackerUid` |
| 6 | **Identity Spoofing (`ownerId`)** | `/workspaces/uid1/employees/EMP-999` | `ownerId: "victimUid"` while authenticated as `uid1` |
| 7 | **ID Poisoning (1.5KB Junk ID)** | `/workspaces/uid1/employees/${"A".repeat(1500)}` | Document ID exceeding 128 chars or containing invalid symbols |
| 8 | **Terminal State Bypass** | `/workspaces/uid1/leaveRequests/LV-084` | Non-admin updating `status: "รออนุมัติ"` when `existing().status == "อนุมัติแล้ว"` |
| 9 | **Value Poisoning on Allowed Key** | `/workspaces/uid1/employees/EMP-004` | Updating `kpiScore: "not-a-number"` or `name: "x".repeat(500)` |
| 10 | **Orphaned Applicant Write** | `/workspaces/uid1/applicants/APP-999` | `jobId: "NON-EXISTENT-JOB"` without atomic `jobPositions/NON-EXISTENT-JOB` |
| 11 | **Temporal Forgery (`createdAt`)** | `/workspaces/uid1/benefits/BEN-1` | Client-supplied past `createdAt` timestamp instead of `request.time` |
| 12 | **Unbounded Array / Blanket List** | `/workspaces/uid1` & `/workspaces/victimUid/employees` | `deletedIds` array with > 100 items or `list` query by non-owner without ownership match |
