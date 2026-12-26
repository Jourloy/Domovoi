# Test builds on your own computers

When an issue comes to the status you choose, a computer of the workspace builds the project, and the result goes straight
to the computers that want it over the local network. For example, agents work on a Windows computer, and a build for
macOS turns up on the MacBook you try the game on. Agents take no part, ordinary commands do the work, so the engine can
be any.

## What you need to do once

1. Install the Domovoi app on the computer that builds and on those that get the result, and sign in to the same
   workspace. On the one that builds, choose the project folder: a copy of the repository with an `origin` remote.
2. Put `.domovoi/build.json` in the project folder and push it to the main branch.
3. On the site, open "Test builds" of the project, press "Set up" and choose the status and the computers. To build by
   status, the work on the project must end in the main branch on the server: "Settings", "Projects". Without that you can
   still press "Build now".
4. Allow the commands in the app when it asks for the first time.
5. Let Domovoi through the firewall on the computer that gets the result. macOS and Windows ask when the first one comes.

```json
{
  "builds": [
    {
      "name": "macOS",
      "os": "windows",
      "steps": ["godot --headless --export-release macOS build/mac/Game.zip"],
      "result": "build/mac/Game.zip"
    }
  ]
}
```

| Field | What it means |
| --- | --- |
| `name` | What people see, up to 60 characters; up to 9 builds with different names |
| `os` | The system of the computer that builds: `macos`, `windows` or `linux`. It is not the system the build is for |
| `steps` | Commands in order, up to 20. The first one that exits with a code other than 0 stops the build |
| `result` | The file or folder the commands make, inside the project folder |

The system's shell (`sh` or `cmd.exe`) runs the commands in the project folder. `DOMOVOI_BUILD_COMMIT` has the full sha of
the commit. The app deletes the old `result` before the commands and makes the folder it lies in. The file must not
contain passwords or keys: it is in the repository.

## Godot

- `macOS` in the example is the name of an export preset. Commit `export_presets.cfg`, and install the export templates on
  the computer that builds.
- Export for macOS as a `.zip`: Windows cannot keep in a folder which files of an app may be run, a zip does.
- Apple Silicon starts only signed apps. For your own tests an ad-hoc signature is enough: choose the built-in one in the
  preset. Distribution needs a certificate and notarization, see [`releases.md`](releases.md).
- After a fresh clone Godot has to import the resources. If the export fails because of that, add
  `godot --headless --import` as the first step.

## Where the result is

In `Domovoi Builds/<project>/<build>` in the home folder; a newer build takes the place of the last one. If the result is
one `.zip`, the app unpacks it. It shows a notification, and a click on it starts the game; "Open" on the app's overview
does the same. While the last build is open on Windows, the new one waits until you close it.

## How it works

- **What is built.** The newest commit of the main branch on the server at the moment the build begins, in a neighboring
  folder, `<repository>-release`, the same one as for releases. Changes in the main folder do not get into it. Issues that
  come to the status before the build begins share one build.
- **The result does not go to the server.** The computer that gets it listens on a free port in the local network, only
  while a result is on its way; the one that built it connects and sends the files. The server tells each only the address
  and the fingerprint of the other's certificate. Both check it, so nobody else in the network can get the files or
  replace them.
- **A break.** If a computer goes to sleep or changes networks, the transfer goes on from where it stopped once both are
  in one network again. The app tries again about once a minute.
- **Queue.** A build takes one slot for heavy programs (`docs/heavy-queue.md`). It does not start while the app is paused,
  during a release or during a measurement. If the app was closed during a build, the build starts again.
- **Permission.** The app asks before the first run and when the commands change. The scripts they call are in the
  repository and can change without a new question.

## When the result does not come

- Both computers must be in the same network. A guest Wi-Fi or "client isolation" on the router keeps devices apart.
- Windows: allow Domovoi on the network you use, "Private" or "Public".
- macOS: "System Settings", "Privacy & Security", "Local Network" must have Domovoi turned on, on both ends if both are Macs.
- A VPN that takes over the local network has to be turned off or let local addresses through.

The page "Test builds" and the page of the issue say what is in the way.

The code: `backend/src/test_builds.rs`, `desktop/src/test-builds.js`, `desktop/src/parcels.js`, `desktop/src/peers.js`,
`frontend/components/test-builds.tsx`; the contract is "Test builds" in [`api.md`](api.md).
