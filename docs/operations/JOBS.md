# Jobs (specs 0105, 0106)

Five jobs run outside Firebase, in GitHub Actions, with an identity that bypasses the security
rules: **silence** (tells a station's owner that a live stream stopped producing minutes),
**usage** (stores the Cloud Monitoring figures as a usage reading for the quota monitor) **integrity** (compares yesterday's minutes with the day summaries; it only reports), **access**
(compares who may read each station in the two databases) and **purge** (removes the stations their owners deleted over 30 days ago, spec 0106). They are
started by hand, from **Actions → Jobs → Run workflow**; unticked `apply` is a dry run that only
prints.

## Setting up the identity (console, once — only after you review the page)

No key is stored: GitHub proves who it is to Google Cloud (Workload Identity Federation).

1. **Service account.** Google Cloud console → project `muonhub` → IAM → Service accounts →
   *Create*: name `muonhub-jobs`. Roles: **Cloud Datastore User** (Firestore), **Firebase Realtime
   Database Viewer**, **Monitoring Viewer**. (Confirm at the first run that RTDB reads succeed with
   the viewer role.)
2. **Workload Identity pool.** IAM → Workload Identity Federation → *Create pool* `github`, provider
   *OpenID Connect* `github-actions`, issuer `https://token.actions.githubusercontent.com`,
   attribute mapping `google.subject = assertion.sub`, `attribute.repository = assertion.repository`,
   and the **attribute condition** (in one line)
   `assertion.repository == 'alexanderkholodov1/muonhub' && assertion.ref == 'refs/heads/main' && assertion.workflow_ref == 'alexanderkholodov1/muonhub/.github/workflows/jobs.yml@refs/heads/main'`:
   no other repository, branch or workflow can use it. With the repository alone, anyone who can push
   a branch could run their own code with this identity.
3. **Let the repository act as the account.** On the service account → *Principals with access* →
   grant **Workload Identity User** to
   `principalSet://iam.googleapis.com/projects/<number>/locations/global/workloadIdentityPools/github/attribute.repository/alexanderkholodov1/muonhub`.
4. **Repository variables** (GitHub → Settings → Secrets and variables → Actions → *Variables*, not
   secrets): `GCP_WORKLOAD_IDENTITY_PROVIDER` =
   `projects/<number>/locations/global/workloadIdentityPools/github/providers/github-actions`,
   `GCP_SERVICE_ACCOUNT` = `muonhub-jobs@muonhub.iam.gserviceaccount.com`, `MUONHUB_PROJECT_ID` =
   `muonhub`, `MUONHUB_DATABASE_URL` = the Realtime Database URL the web uses.

Until these exist, a run stops at its first step and names what is missing.

## Running

- **silence:** a live stream (not a history stream, not stopped) whose newest complete minute is
  older than 15 minutes. Each silence is told once: the jobs keep a ledger (`jobLedger`, closed to
  every client), so neither a rerun nor a deleted notification repeats it.
- **purge:** run it dry first and read the list. It needs write access to the Realtime Database
  (**Firebase Realtime Database Admin** instead of Viewer). What it removes cannot be recovered.
- **access:** compares who may read each station's data in the Realtime Database with Firestore, which
  decides; with `apply` it corrects the difference. Run it after a transfer that stopped halfway, or
  when somebody reports a station they cannot reach. It also names the access entries of stations or
  streams that do not exist (removed with `apply`; run it twice before, a station being created shows
  for a moment) and says when an account is administrator in one database only, which only a person
  corrects. It needs the same write access as purge.
- The lines a job prints are public (public repository): only ids of stations and streams.
- **usage:** Realtime Database storage, download (month) and connections (peak), Firestore reads,
  writes and deletes (since midnight Pacific time). Firestore storage and egress, Hosting and
  Auth's monthly active users have no metric: keep typing them in the admin area.
- **integrity:** for yesterday (UTC), every stream's minutes against its day summary, and every
  history mirror whose stream is not labelled imported; with `apply`, one notification per admin.

## Backup (spec 0112)

On a trusted machine, with an identity that can read the project (never on GitHub):

```bash
MUONHUB_BACKUP_RECIPIENTS="age1…" muonhub-jobs backup muonhub-2027-01-01.age
MUONHUB_BACKUP_IDENTITY="…" muonhub-jobs check-backup muonhub-2027-01-01.age
```

The files go to the private repository `muonhub-vault`, one release per backup; its README has the public key and
the commands. The recipients are age public keys, one or more; keep a private key off every machine. It keeps every type
of value Firestore can hold, and the Google sign-in of each account. The backup
reads every document once: look first at how many of the day's 50 000 reads are left.
`restore-backup <file>` works only into an empty project, and people then ask for a new password.

Locally, against the emulators: `pnpm --filter @muonhub/jobs test:emulator`.
