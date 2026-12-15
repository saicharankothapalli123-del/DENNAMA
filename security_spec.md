# DCPL 2.0 Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants
1. **Admin Authority**: Only verified administrators (`admins/{uid}` document or bootstrapped verified admin `kothapallesaicharan18@gmail.com`) may create, edit, or delete seasons, teams, players, matches, performances, standings, announcements, notifications, site settings (including mobile/desktop backgrounds), and backups.
2. **PII Isolation**: User documents in `/users/{userId}` and push subscriptions in `/pushSubscriptions/{subId}` contain personal data (email, endpoint keys) and are readable ONLY by the document owner or a verified admin.
3. **No Self-Privilege Escalation**: A user creating their own `/users/{userId}` document MUST set `role: "user"` and CANNOT update `role`, `uid`, `email`, or `createdAt`.
4. **Immutable Audit Trail**: Documents in `/auditLogs/{logId}` can only be created by verified admins with `actorUid == request.auth.uid`, and can NEVER be updated or deleted.
5. **Relational Integrity**: Matches reference valid `seasonId`, `teamAId`, `teamBId`; Performances reference valid `matchId`, `seasonId`, `teamId`, `playerId`.
6. **Strict Schema & Bounds**: Every document ID passes `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), every string has explicit `.size()` bounds, arrays are strictly bounded (`<= 30`), and shadow/unknown keys are blocked via `hasOnly()`.
7. **Server Timestamps**: `createdAt` and `updatedAt` are validated against `request.time` (serverTimestamp) on writes, and `createdAt` is immutable on update.
8. **Terminal State Protection**: Completed matches (`status == "completed"`) cannot be modified by ordinary users; only verified admins can correct or recalculate a completed match.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Escalation on Create**: Regular user attempts `POST /users/{uid}` with `{ role: "admin" }`. Expected: `PERMISSION_DENIED`.
2. **Role Tampering on Update**: Regular user attempts `PATCH /users/{uid}` with `{ role: "admin" }`. Expected: `PERMISSION_DENIED`.
3. **Shadow Field Injection**: Regular user attempts `PATCH /users/{uid}` with `{ displayName: "Valid", isSuperAdmin: true }`. Expected: `PERMISSION_DENIED`.
4. **Cross-User PII Read**: Authenticated User B attempts `GET /users/{userA_uid}`. Expected: `PERMISSION_DENIED`.
5. **Unverified Admin Email Spoof**: Request claims `email: "kothapallesaicharan18@gmail.com"` with `email_verified: false` to edit `/settings/backgrounds`. Expected: `PERMISSION_DENIED`.
6. **Unauthorized Official Score Modification**: Regular user attempts `PATCH /matches/m1` to alter `winnerTeamId` or `inningsA`. Expected: `PERMISSION_DENIED`.
7. **Unauthorized Background Replacement**: Regular user attempts `PATCH /settings/backgrounds` to hijack `mobileBackgroundUrl` / `desktopBackgroundUrl`. Expected: `PERMISSION_DENIED`.
8. **ID Poisoning Attack**: Attacker attempts `PUT /teams/invalid$id..with..spaces` or 200-char ID. Expected: `PERMISSION_DENIED`.
9. **Denial-of-Wallet Oversized String**: Attacker attempts to write 50KB `displayName` or `endpoint`. Expected: `PERMISSION_DENIED`.
10. **Audit Log Deletion / Tampering**: Even an Admin attempts `DELETE /auditLogs/log1` or `PATCH /auditLogs/log1`. Expected: `PERMISSION_DENIED`.
11. **Push Subscription Hijacking**: User B attempts to read or overwrite User A's `/pushSubscriptions/{subId}` (`uid: userA`). Expected: `PERMISSION_DENIED`.
12. **Client-Forged Timestamp / Immutable Field Mutation**: User attempts to modify `createdAt` on `/users/{uid}` update or forge a past `updatedAt`. Expected: `PERMISSION_DENIED`.
