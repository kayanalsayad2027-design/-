# Security Specification & Threat Model — المساعد القانوني اليمني

## 1. Data Invariants (Strict Multi-Tenant Isolation)
1. **Strict Firm Isolation (Tenant Boundary)**: Every firm resource (`members`, `invites`, `sessions`, `clients`, `cases`, `hearings`, `tasks`, `documents`, `timeline`, `drafts`, `versions`, `customLaws`, `customClauses`, `agentLogs`, `auditLogs`, `invoices`, `appointments`, `agentTrainings`) is stored under `/firms/{firmId}/...` and is strictly readable/writable ONLY by verified active members of that exact `{firmId}` via `/firms/{firmId}/members/$(request.auth.uid)`.
2. **Verified Email Identity**: No write operation is permitted unless `request.auth != null && request.auth.token.email_verified == true`.
3. **Immutable Ownership & Temporal Integrity**: `createdAt`, `createdByUid`, `uid`, `ownerUid`, and `firmId` cannot be spoofed or mutated after creation. Timestamps `createdAt` and `updatedAt` are validated against `request.time`.
4. **Role-Based Access Control (RBAC)**:
   - `owner`: Full firm administration, letterhead/logo branding, member/role management, session revocation, billing, all legal/case operations, draft approval.
   - `partner`: Firm profile & letterhead branding, member invitations, all case/client/document/draft operations, draft approval.
   - `lawyer`: Create/edit clients, cases, hearings, tasks, documents, drafts, custom clauses; approve own/assigned legal drafts.
   - `paralegal`: Create/edit clients, tasks, hearings, draft memos, custom clauses (cannot approve legal drafts or manage firm roles).
   - `admin_staff`: Manage clients, hearings, and administrative tasks (cannot approve drafts or delete cases).
   - `billing`: Read-only access to firm metadata, clients, and cases for billing; manage firm invoices & partial settlements; cannot alter legal drafts or case facts.
5. **Drafts & Human-in-the-Loop Guarantee**: All AI-generated or manually created petitions (`drafts`) default to `status == 'draft'` and can only transition to `approved` by `owner`, `partner`, or `lawyer`.
6. **Path ID & Payload Bounds**: Every document ID must match `^[a-zA-Z0-9_-]+$` and `<= 128` chars; strings (including case `judgeName <= 150`, `followUpByName <= 150`, `requiredLawyerAction <= 500`, `nextHearingDate <= 40`, and `followUpMode` in `['lawyer', 'trainee']`), base64 logo data URIs (`<= 250000` chars, strict `data:image/(png|jpeg|jpg|webp);base64,...`), and bounded arrays (`parties <= 10`, `citations <= 20`) enforce explicit size limits.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Tenant Client Read**: User of Firm A tries `get(/firms/firmB/clients/client1)` -> `PERMISSION_DENIED`.
2. **Cross-Tenant Case List Scraping**: User of Firm A queries `list(/firms/firmB/cases)` -> `PERMISSION_DENIED`.
3. **Privilege Self-Escalation on Profile**: User tries updating `/users/{uid}` or `/firms/{firmId}/members/{uid}` to set `role: "owner"` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Client**: Payload includes `isVerified: true` or `adminOverride: true` beyond `hasOnly(...)` -> `PERMISSION_DENIED`.
5. **Unverified Email Spoofing**: Request with `email_verified: false` tries to create a firm or client -> `PERMISSION_DENIED`.
6. **Orphaned Sub-Resource Creation**: Creating a hearing under `/firms/{firmId}/cases/nonexistentCase/hearings/h1` without existing parent case -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Payload attempts `createdAt` in the past/future instead of `request.time` -> `PERMISSION_DENIED`.
8. **ID Poisoning**: Document ID > 128 chars or containing `../` or `$` -> `PERMISSION_DENIED`.
9. **Paralegal Approving Legal Draft**: Member with `role: "paralegal"` attempts to update draft `status` to `"approved"` -> `PERMISSION_DENIED`.
10. **Terminal State Tampering**: Attempting to modify an `approved` legal draft's content directly without creating a new version or non-owner tampering -> `PERMISSION_DENIED`.
11. **Suspended Member Residual Access**: Member whose `status` in `/firms/{firmId}/members/{uid}` is `"suspended"` tries reading `/firms/{firmId}/cases` -> `PERMISSION_DENIED`.
12. **Unbounded Array / Payload DoS**: Case `parties` list > 10 items or `factsSummary` > 20,000 chars -> `PERMISSION_DENIED`.

## 3. Automated Verification
Verified via `tests/tenant-isolation.test.ts` and `eslint` (`@firebase/eslint-plugin-security-rules`) against `firestore.rules`.
