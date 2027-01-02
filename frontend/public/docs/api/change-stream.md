# Change stream

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

`GET /workspaces/{slug}/events` (member, agent) is a `text/event-stream`. The event `data: changed` arrives right after
connecting and after every change to issues, comments, video and 3D model processes, deals, contacts, conversations, the
settings of how agents work or a computer's report, whoever made it: a person, an agent or MCP. The event does not say
what changed: the client rereads whatever it shows. The first event closes the gap between connections, so no separate
check is needed after reconnecting.

- Changes of one transaction give one event.
- An empty comment (`:`) arrives every 20 seconds. A minute of silence means the connection is lost.
- After 10 minutes the server closes the stream and the client opens a new one: this way access is checked again.
- The token goes in `Authorization`, so the browser's `EventSource` does not fit; the site reads the stream with
  `fetch`.
- The event also arrives after game statistics are collected, and when reactions and comments to Telegram posts come in.
- Changes to statuses, labels, projects and members give no events by themselves.
- When a profile's appearance changes, people in its author's workspaces receive `data: appearance`.
  The site requests `Bootstrap` again. The picture itself is not in the event.
- When somebody opens the "Now" page on the site or an owner presses a button on it, agents receive `data: computer`,
  people do not ("A computer right now").
- When a new version of the tray app is published, agents receive `data: release`, people do not. The API learns of it
  from the file `version` of the latest GitHub release, which it reads once a minute (`events::watch_releases`); while
  GitHub is out of reach, the event does not arrive. The tray app looks for the update at once and, having downloaded
  it, takes no new issues and restarts as soon as the current runs end.

The signals come from database triggers through `NOTIFY`, and `backend/src/events.rs` hands them out. The tray app waits
2 seconds after the last event, so that a series of edits gives one check, and every 5 minutes (every minute without the
stream) it checks the site without events too.
