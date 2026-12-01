# Hope Private - release feed

Public download and update host for **Hope Private**, a private edition of Hope
shared with selected customers. The source lives in a separate private repo.

This repository is public only because the in-app updater fetches
`raw.githubusercontent.com` without a token. Nothing here is the public product.

## Contents

- `feed/` - the signed update manifests and payload zip the app reads on launch:

  | File | Purpose |
  |---|---|
  | `latest.json` + `.sig` | version, zip URL, notes, `minHope`, forced flag |
  | `payload.json` + `.sig` | every file in the zip with its SHA-256 |
  | `hope-<version>.zip` | the app and its DLLs |

  Both manifests are signed and the app refuses bytes that fail the signature.

- Releases - one per version, carrying `AskHopePrivateSetup-<version>.exe`.

## Publishing a version

From the source repo, `installer\build-release.cmd` produces
`dist\AskHopePrivateSetup-<version>.exe` and a signed `dist\feed\`.

1. Copy `dist\feed\*` over `feed/` and commit ("feed <version>").
2. Create release `v<version>`, attach the setup, paste `dist\notes-<version>.md`.

Never overwrite an existing release or an existing version in `feed/` - installed
copies verify the hash they were given, and old downloads must keep working.

## Install

Customers run `AskHopePrivateSetup-<version>.exe` from the newest release and
approve the administrator prompt. Updates arrive in-app from `feed/` afterwards;
an install is needed once.
