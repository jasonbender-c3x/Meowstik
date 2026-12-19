# Shared documentation sync

`!SYNC` is the local mirror of the shared Google Drive folder configured by
the setup scripts. The Drive path defaults to `gdrive:!SYNC`.

- `Galatea/` contains shared Galatea documents.
- `meowstik/` contains shared Meowstik documents.
- `.history/` contains snapshots created before an applied sync.

The synced payload is intentionally ignored by Git. Keep installation and
workflow changes in the repository; keep shared documents in Drive and this
directory.

Run `scripts/setup-sync.sh` once, then use `scripts/sync-docs.sh` to preview a
sync. Add `--apply` only after reviewing the dry-run output.
