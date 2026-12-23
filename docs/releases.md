# Releasing a project with one button

The "Release" button on a project's "Releases" page takes one commit and hands it to the computers of the workspace:
each builds and sends out the platforms for its own system. Agents take no part, ordinary commands do the work. What
exactly to run is described by a file in the project's repository, so the engine and the store can be any.

## What you need to do once

1. Install the Domovoi app on every computer that builds, and choose the project folder in it: a copy of the repository
   with an `origin` remote. The project may be given to agents on only one computer; for a release the folder is enough.
2. Sign in to the store on every computer. For Steam, run `steamcmd +login <login> +quit` once and confirm the sign-in:
   after that SteamCMD lets you in by the login alone. Domovoi does not ask for passwords or keep them.
3. Put `.domovoi/release.json` in the project folder and push it.

```json
{
  "channels": ["testing"],
  "targets": [
    {
      "name": "Windows and Linux",
      "os": "windows",
      "steps": ["pwsh -NoProfile -File Tools/Release.ps1"]
    },
    {
      "name": "macOS",
      "os": "macos",
      "steps": ["bash Tools/release-mac.sh"]
    }
  ],
  "check": {
    "os": "macos",
    "steps": ["bash Tools/check-branch.sh"]
  }
}
```

| Field | What it means |
| --- | --- |
| `channels` | Where you can release to, such as Steam branches; the first is selected by default. Leave it out if there is only one place |
| `targets` | What to build, up to 9. `os` is the system of the computer that builds: `macos`, `windows` or `linux` |
| `steps` | Commands in order, up to 20. The first one that exits with a code other than 0 stops the platform |
| `check` | An optional last step: starts when all platforms are ready. `name` can be left out |

The file must not contain passwords or keys: it is in the repository.

## What the commands get

The system's shell (`sh` or `cmd.exe`) runs the commands in the project folder at the chosen commit. The environment
has:

| Variable | Value |
| --- | --- |
| `DOMOVOI_RELEASE_COMMIT` | The full sha of the commit |
| `DOMOVOI_RELEASE_CHANNEL` | The chosen channel or an empty string |
| `DOMOVOI_RELEASE_OUTPUT` | A file to which a command can append `key=value` lines, such as `BuildID=123`. The site shows them |
| `DOMOVOI_RELEASE_RESULTS` | For `check`: a JSON file with what the platforms wrote, `{"macOS": {"BuildID": "123"}}` |

## Steam

SteamCMD sets a build live at once only in a beta branch (`SetLive` in the build script). It does not change the
`default` branch: a person sets a build live for all players in Steamworks.

Platforms from two computers are two separate uploads to one app. The Steamworks documentation does not say what ends up
in the branch if each upload contains only its own depots. Check this on a test branch before the first real release,
and add a `check` that compares the depot manifests in the branch with the uploaded ones.

## How it works

- **Commands do not go to the server.** The app reports only the commit, the channels and the names of the platforms,
  and reads the commands from git at the commit being released.
- **Permission.** Before the first run the app shows the commands to the owner at this computer. The permission holds
  until the commands change. The scripts they call are in the repository and can change without a new question.
- **A folder of its own.** The build runs in a neighboring folder, `<repository>-release` (a git worktree). Changes in
  the main folder and an open editor do not get in its way or into the release. Files from `.gitignore` stay in it, so
  the next build reuses what is ready. The app does not touch a folder of that name that is not its own.
- **Queue.** A release takes all the slots for heavy programs (`docs/heavy-queue.md`) and waits until agents free them.
  A measurement and a release do not run at the same time.
- **A computer is offline.** Its platform waits, the others build. If the app was closed during a build, the build
  counts as failed: it does not start again by itself, so that nothing is uploaded twice.
- **Trying again** runs only the failed and stopped platforms, on the same commit.

The code: `backend/src/shipments.rs`, `desktop/src/shipping.js`, `frontend/components/shipments.tsx`; the contract is
"Releases" in [`api.md`](api.md).
