# Krikbuzz Live – Security Specification (Phase 0)

## Data Invariants
1. **Role Isolation**: Only documents inside `/admins/{uid}` or the verified bootstrapped admin email (`spogebob2004@gmail.com` with `email_verified == true`) satisfy `isAdmin()`. Fans can never self-assign `role: "admin"` during signup or profile updates.
2. **PII Protection**: `/users/{uid}` contains `email` and is readable strictly by `isOwner(uid)` or `isAdmin()`. Public standings live exclusively in `/leaderboard/{uid}` with zero email or contact fields.
3. **Admin-Only Match Integrity**: Only `isAdmin()` can create, update, or delete `/matches/{matchId}` and `/matches/{matchId}/balls/{ballId}`.
4. **Master Gate on Subcollections**: Ball events (`/matches/{matchId}/balls/{ballId}`) and fan chat messages (`/matches/{matchId}/messages/{messageId}`) require the parent `/matches/{matchId}` to exist on creation.
5. **Prediction Stake Atomicity**: Creating a prediction in `/predictions/{predictionId}` requires `status == 'pending'`, `awardedPoints == 0`, `stakePoints` in `[25, 500]`, parent match `status == 'live'`, and an atomic `writeBatch` deducting the exact `stakePoints` from `/leaderboard/{uid}.points`.
6. **Anti-Cheat Points Protection**: Fans cannot increase their own `/leaderboard/{uid}.points`, `predictionsTotal`, `predictionsWon`, `accuracy`, or `streak`. Only `isAdmin()` can resolve predictions (`pending -> won | lost`) and award points.
7. **Immutable & Temporal Fields**: `createdAt`, `updatedAt` must equal `request.time`; `userId`, `uid`, `matchId`, and `createdAt` cannot change after creation.
8. **Secure List Queries**: `/predictions` `list` rules enforce `isAdmin() || resource.data.userId == request.auth.uid`.

## Dirty Dozen Adversarial Payloads
1. **Self-Assigned Admin**: Fan signs up with `{ role: "admin" }` in `/users/{uid}` -> DENIED.
2. **Role Escalation Update**: Fan updates own `/users/{uid}` adding `{ role: "admin" }` -> DENIED.
3. **Shadow Ghost Field**: Fan writes `{ isVerified: true }` on `/predictions` or `/users` -> DENIED (`hasOnly`).
4. **Cross-User PII Read**: Fan A reads `/users/{fanBUid}` -> DENIED (`isOwner` / `isAdmin`).
5. **Fake Admin Email Spoof**: Request claims `email: "spogebob2004@gmail.com"` with `email_verified: false` -> DENIED.
6. **Fan Writes Match Score**: Non-admin fan tries to update `/matches/ind-aus-t20-42` runs -> DENIED.
7. **Fan Posts Fake Ball Event**: Non-admin fan tries to create `/matches/ind-aus-t20-42/balls/fake1` -> DENIED.
8. **Leaderboard Point Inflation**: Fan updates `/leaderboard/{uid}` to `{ points: 999999 }` -> DENIED.
9. **Free Prediction Without Deduction**: Fan creates `/predictions/{id}` without deducting `stakePoints` from `/leaderboard/{uid}` in the same batch -> DENIED (`getAfter`).
10. **Self-Resolving Prediction**: Fan updates own `/predictions/{id}` to `{ status: "won", awardedPoints: 500 }` -> DENIED (`isAdmin`).
11. **Unscoped Prediction Scraping**: Fan runs unbounded `list` on `/predictions` without `where('userId', '==', uid)` -> DENIED.
12. **Poisoned ID / Oversized Chat**: Chat message with 1500-char `text` or invalid path ID `../bad$id` -> DENIED (`isValidId` + `.size()`).
