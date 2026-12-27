//! The branches of a project ("Branches" in `docs/api.md`): what is open now and how the work got to the main branch. The apps
//! read them from the folders of the project; here they are put together with the issues. Work often gets to the main branch
//! without a merge and leaves no branch in git, so the commits agents have made for an issue (`run_results`) are drawn as one.

use crate::{
    App, E, J, P, R, User,
    auth::{Role, Viewer, access},
    automation::{AWAY, announce},
    computers, waiting,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, types::Json as Stored};
use std::collections::HashMap;
use uuid::Uuid;

const COMMITS: usize = 5000;
const BRANCHES: usize = 1000;
/// Commits of one branch that are shown; `total` counts all of them.
const SHOWN: usize = 30;
/// Work on an issue that went on after such a pause is another line.
const PAUSE: Duration = Duration::days(2);

/* ---------- What a computer tells ---------- */

#[derive(Clone, Serialize, Deserialize)]
pub struct Commit {
    sha: String,
    /// When it was written.
    at: DateTime<Utc>,
    subject: String,
}

/// All the lists go from new to old.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MainCommit {
    #[serde(flatten)]
    commit: Commit,
    /// A rebase gives it a later time than `at`.
    landed_at: DateTime<Utc>,
    tag: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct Open {
    name: String,
    /// It is on the git server; otherwise only on this computer.
    server: bool,
    issue: Option<String>,
    /// When the commit of the main branch it goes on from was made.
    from: Option<DateTime<Utc>>,
    ahead: i64,
    behind: i64,
    /// Files that cannot be merged without a person; none when git there cannot tell.
    conflicts: Option<Vec<String>>,
    commits: Vec<Commit>,
}

#[derive(Serialize, Deserialize)]
struct Merged {
    /// Of the branch, or what the merge says when it does not name it.
    name: String,
    sha: String,
    at: DateTime<Utc>,
    from: Option<DateTime<Utc>>,
    total: i64,
    commits: Vec<Commit>,
}

#[derive(Serialize, Deserialize)]
pub struct Report {
    main: String,
    /// The git server answered; otherwise this may be old.
    reached: bool,
    commits: Vec<MainCommit>,
    branches: Vec<Open>,
    merged: Vec<Merged>,
}

impl Commit {
    fn valid(&self) -> bool {
        (40..=64).contains(&self.sha.len())
            && self.sha.bytes().all(|b| b.is_ascii_hexdigit())
            && self.subject.chars().count() <= 200
            && !self.subject.contains('\0')
    }
}

impl Report {
    fn valid(&self) -> bool {
        let name = |text: &str| (1..=200).contains(&text.chars().count()) && !text.contains('\0');
        name(&self.main)
            && (1..=COMMITS).contains(&self.commits.len())
            && self.branches.len() <= BRANCHES
            && self.merged.len() <= BRANCHES
            && self
                .commits
                .iter()
                .all(|c| c.commit.valid() && c.tag.iter().all(|t| name(t)))
            && self.branches.iter().all(|b| {
                name(&b.name)
                    && b.issue.iter().all(|i| name(i))
                    && b.conflicts.iter().flatten().all(|f| name(f))
                    && !b.commits.is_empty()
                    && b.commits.iter().all(Commit::valid)
            })
            && self
                .merged
                .iter()
                .all(|m| name(&m.name) && m.commits.iter().all(Commit::valid))
    }
}

pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<Report>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    if !input.valid() {
        return Err(E::Bad("The branches are recorded incorrectly."));
    }
    let mut tx = app.pool.begin().await?;
    let own = computers::of(&mut tx, ws.id, &viewer)
        .await?
        .ok_or(E::Forbidden)?;
    let known: Option<bool> = sqlx::query_scalar(
        "SELECT true FROM projects WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL FOR KEY SHARE",
    )
    .bind(project)
    .bind(ws.id)
    .fetch_optional(&mut *tx)
    .await?;
    known.ok_or(E::NotFound("Project not found."))?;
    let done = sqlx::query(
        "INSERT INTO project_branches (project_id, computer_id, report) VALUES ($1, $2, $3)
         ON CONFLICT (project_id, computer_id) DO UPDATE SET report = $3 WHERE project_branches.report IS DISTINCT FROM $3",
    )
    .bind(project)
    .bind(own)
    .bind(Stored(&input))
    .execute(&mut *tx)
    .await?;
    if done.rows_affected() > 0 {
        announce(&mut tx, ws.id).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------- The site ---------- */

#[derive(Clone, Serialize)]
struct Computer {
    id: Uuid,
    name: String,
    online: bool,
}

#[derive(FromRow)]
struct Told {
    id: Uuid,
    name: String,
    online: bool,
    at: DateTime<Utc>,
    report: Stored<Report>,
}

/// A line beside the main branch: a branch, or the work on an issue that has left none.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Branch {
    id: String,
    name: Option<String>,
    /// `DOM-12`; replaced with the issue itself in the answer.
    #[serde(skip)]
    issue: Option<String>,
    /// The only computer that has it; none for one on the server.
    computer: Option<Computer>,
    from: Option<DateTime<Utc>>,
    merged_at: Option<DateTime<Utc>>,
    ahead: i64,
    behind: i64,
    conflicts: Option<Vec<String>>,
    total: i64,
    commits: Vec<Commit>,
}

/// The issue the name of a branch tells of: `dom-12-rain` is of DOM-12.
fn issue_in(name: &str, key: &str) -> Option<String> {
    let (name, key) = (name.to_ascii_uppercase(), format!("{key}-"));
    name.match_indices(&key).find_map(|(at, _)| {
        let digits: String = name[at + key.len()..]
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        let apart = !name[..at].ends_with(|c: char| c.is_ascii_alphanumeric());
        (apart && !digits.is_empty()).then(|| format!("{key}{digits}"))
    })
}

/// Everything beside the main branch, and the ids of these lines by the commits of the main branch that brought them.
/// first: what the computer that knows the newest tells, others: the rest; works: a commit → the issue an agent made it for.
fn lines(
    first: Told,
    others: Vec<Told>,
    works: &HashMap<String, String>,
    key: &str,
) -> (Report, Vec<Branch>, HashMap<String, String>) {
    let made_for = |commits: &[Commit]| commits.iter().find_map(|c| works.get(&c.sha).cloned());
    let computer = |t: &Told| Computer {
        id: t.id,
        name: t.name.clone(),
        online: t.online,
    };
    let mut open: Vec<(Computer, Open)> = Vec::new();
    let whose = computer(&first);
    let Stored(mut main) = first.report;
    open.extend(
        std::mem::take(&mut main.branches)
            .into_iter()
            .map(|b| (whose.clone(), b)),
    );
    for told in others {
        let whose = computer(&told);
        // What is on the server the first one knows better.
        let own = told.report.0.branches.into_iter().filter(|b| !b.server);
        open.extend(own.map(|b| (whose.clone(), b)));
    }

    let mut lines: Vec<Branch> = Vec::new();
    let mut brought = HashMap::new();
    let mut landed: Vec<&str> = main.commits.iter().map(|c| c.commit.sha.as_str()).collect();
    landed.extend(
        main.merged
            .iter()
            .flat_map(|m| &m.commits)
            .map(|c| c.sha.as_str()),
    );
    for (whose, b) in open {
        // A computer that has been away since does not know that it was merged.
        if landed.contains(&b.commits[0].sha.as_str()) {
            continue;
        }
        let line = Branch {
            id: b.name.clone(),
            issue: made_for(&b.commits).or(b.issue),
            name: Some(b.name),
            computer: (!b.server).then_some(whose),
            from: b.from,
            merged_at: None,
            ahead: b.ahead,
            behind: b.behind,
            conflicts: b.conflicts,
            total: b.ahead,
            commits: b.commits,
        };
        // Two computers have a branch of one name: the one gone further.
        match lines.iter_mut().find(|l| l.id == line.id) {
            Some(same) if same.commits[0].at < line.commits[0].at => *same = line,
            Some(_) => {}
            None => lines.push(line),
        }
    }
    let line = |id: &str, name: Option<String>, issue: Option<String>| Branch {
        id: id.to_owned(),
        name,
        issue,
        computer: None,
        from: None,
        merged_at: None,
        ahead: 0,
        behind: 0,
        conflicts: None,
        total: 0,
        commits: Vec::new(),
    };
    for m in &main.merged {
        brought.insert(m.sha.clone(), m.sha.clone());
        lines.push(Branch {
            from: m.from,
            merged_at: Some(m.at),
            total: m.total,
            commits: m.commits.clone(),
            ..line(
                &m.sha,
                Some(m.name.clone()),
                made_for(&m.commits).or_else(|| issue_in(&m.name, key)),
            )
        });
    }
    // The issue → its last line, which older commits go on, and the time of its oldest one.
    let mut last: HashMap<&String, (usize, DateTime<Utc>)> = HashMap::new();
    for c in &main.commits {
        let Some(issue) = works.get(&c.commit.sha) else {
            continue;
        };
        let at = match last.get(issue) {
            Some((at, time)) if *time - c.landed_at <= PAUSE => *at,
            _ => {
                lines.push(Branch {
                    merged_at: Some(c.landed_at),
                    ..line(&c.commit.sha, None, Some(issue.clone()))
                });
                lines.len() - 1
            }
        };
        last.insert(issue, (at, c.landed_at));
        let line = &mut lines[at];
        line.total += 1;
        line.from = Some(line.from.map_or(c.commit.at, |t| t.min(c.commit.at)));
        if line.commits.len() < SHOWN {
            line.commits.push(c.commit.clone());
        }
        brought.insert(c.commit.sha.clone(), line.id.clone());
    }
    (main, lines, brought)
}

/// What the page tells of an issue.
#[derive(FromRow)]
struct Issue {
    identifier: String,
    title: String,
    #[sqlx(json(nullable))]
    works: Option<User>,
    #[sqlx(json(nullable))]
    worked: Option<User>,
    waits: bool,
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let mut conn = app.pool.acquire().await?;
    // A computer without the folder any more knows nothing new. What is told is true until the computer was last heard of.
    let mut told: Vec<Told> = sqlx::query_as(
        "SELECT c.id, c.name, c.reported_at AS at, c.reported_at > now() - $3::interval AS online, b.report
         FROM project_branches b JOIN computers c ON c.id = b.computer_id JOIN projects p ON p.id = b.project_id
         WHERE b.project_id = $1 AND c.workspace_id = $2 AND p.workspace_id = $2 AND p.archived_at IS NULL
           AND c.report -> 'projects' ? $1::text
         ORDER BY (b.report -> 'commits' -> 0 ->> 'landedAt')::timestamptz DESC, (b.report ->> 'reached')::bool DESC,
                  c.reported_at DESC",
    )
    .bind(project)
    .bind(ws.id)
    .bind(AWAY)
    .fetch_all(&mut *conn)
    .await?;
    if told.is_empty() {
        return Ok(Json(
            json!({"read": null, "main": "", "commits": [], "branches": []}),
        ));
    }
    let first = told.remove(0);
    let read = json!({"at": first.at, "reached": first.report.reached,
        "computer": {"id": first.id, "name": first.name, "online": first.online}});

    let (key,): (String,) = sqlx::query_as("SELECT key FROM workspaces WHERE id = $1")
        .bind(ws.id)
        .fetch_one(&mut *conn)
        .await?;
    let works: HashMap<String, String> = sqlx::query_as::<_, (String, String)>(
        "SELECT c ->> 'sha', $2 || '-' || i.number
         FROM issues i JOIN run_results x ON x.issue_id = i.id CROSS JOIN LATERAL jsonb_array_elements(x.commits) c
         WHERE i.project_id = $1 AND i.archived_at IS NULL AND jsonb_typeof(x.commits) = 'array'",
    )
    .bind(project)
    .bind(&key)
    .fetch_all(&mut *conn)
    .await?
    .into_iter()
    .collect();
    let (main, lines, brought) = lines(first, told, &works, &key);

    let numbers: Vec<i32> = lines
        .iter()
        .filter_map(|l| {
            let (its, number) = l.issue.as_ref()?.rsplit_once('-')?;
            (its == key).then(|| number.parse().ok())?
        })
        .collect();
    let user = "json_build_object('id', u.id, 'name', u.name, 'kind', u.kind)";
    let issues: Vec<Issue> = sqlx::query_as(&format!(
        "SELECT $5 || '-' || i.number AS identifier, i.title,
                (SELECT {user} FROM computers c CROSS JOIN LATERAL jsonb_array_elements(c.report -> 'agents') a
                 JOIN users u ON u.id::text = a ->> 'id'
                 WHERE c.workspace_id = i.workspace_id AND c.reported_at > now() - $4::interval
                   AND a -> 'running' ? ($5 || '-' || i.number) ORDER BY u.name LIMIT 1) AS works,
                (SELECT {user} FROM run_results x JOIN agent_runs r ON r.id = x.run_id JOIN users u ON u.id = r.agent_id
                 WHERE x.issue_id = i.id AND jsonb_typeof(x.commits) = 'array' AND x.commits <> '[]'
                 ORDER BY r.ended_at DESC, r.id LIMIT 1) AS worked,
                {} OR EXISTS (SELECT 1 FROM ({}) a WHERE a.issue_id = i.id AND (a.person IS NULL OR a.person = $3)) AS waits
         FROM issues i JOIN statuses s ON s.id = i.status_id
         WHERE i.project_id = $1 AND i.archived_at IS NULL AND i.number = ANY($2)",
        waiting::handed(),
        waiting::asks(),
    ))
    .bind(project)
    .bind(&numbers)
    .bind(viewer.id)
    .bind(AWAY)
    .bind(&key)
    .fetch_all(&mut *conn)
    .await?;
    let issues: HashMap<&str, &Issue> = issues.iter().map(|i| (i.identifier.as_str(), i)).collect();

    let branches: Vec<Value> = lines
        .iter()
        .filter_map(|line| {
            let issue = line.issue.as_deref().and_then(|id| issues.get(id));
            // Only the issue lets it out of the computer, and that one is in the archive or gone.
            if line.computer.is_some() && issue.is_none() {
                return None;
            }
            let state = match issue {
                _ if line.merged_at.is_some() => "merged",
                Some(issue) if issue.works.is_some() => "working",
                Some(issue) if issue.waits => "waiting",
                _ => "open",
            };
            let mut out = json!(line);
            out["state"] = json!(state);
            out["issue"] =
                json!(issue.map(|i| json!({"identifier": i.identifier, "title": i.title})));
            let now = issue.and_then(|i| i.works.as_ref().filter(|_| state == "working"));
            out["agent"] = json!(now.or(issue.and_then(|i| i.worked.as_ref())));
            Some(out)
        })
        .collect();
    let commits: Vec<Value> = main
        .commits
        .iter()
        .map(|c| {
            let mut out = json!(c);
            out["branch"] = json!(brought.get(&c.commit.sha));
            out
        })
        .collect();
    Ok(Json(
        json!({"read": read, "main": main.main, "commits": commits, "branches": branches}),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn commit(name: &str, hour: i64) -> Commit {
        Commit {
            sha: name.into(),
            at: DateTime::from_timestamp(hour * 3600, 0).unwrap(),
            subject: name.into(),
        }
    }

    fn told(name: &str, main: Vec<Commit>, branches: Vec<(bool, Commit)>) -> Told {
        let branches = branches.into_iter().map(|(server, c)| Open {
            name: "rain".into(),
            server,
            issue: Some("DOM-1".into()),
            from: None,
            ahead: 1,
            behind: 0,
            conflicts: None,
            commits: vec![c],
        });
        Told {
            id: Uuid::new_v4(),
            name: name.into(),
            online: true,
            at: Utc::now(),
            report: Stored(Report {
                main: "main".into(),
                reached: true,
                branches: branches.collect(),
                commits: main
                    .into_iter()
                    .map(|commit| MainCommit {
                        landed_at: commit.at,
                        commit,
                        tag: None,
                    })
                    .collect(),
                merged: Vec::new(),
            }),
        }
    }

    #[test]
    fn a_name_tells_of_an_issue() {
        assert_eq!(issue_in("dom-12-rain", "DOM").as_deref(), Some("DOM-12"));
        assert_eq!(issue_in("fix/DOM-7", "DOM").as_deref(), Some("DOM-7"));
        assert_eq!(issue_in("random-7", "DOM"), None);
        assert_eq!(issue_in("dom-rain", "DOM"), None);
        assert_eq!(issue_in("дождь-dom-3", "DOM").as_deref(), Some("DOM-3"));
    }

    #[test]
    fn work_that_left_no_branch_is_a_line_of_its_issue() {
        let main = vec![
            commit("e", 100),
            commit("d", 99),
            commit("c", 10),
            commit("b", 9),
            commit("a", 8),
        ];
        let works = ["e", "c", "a"].map(|sha| (sha.to_owned(), "DOM-1".to_owned()));
        let (_, lines, brought) = lines(told("PC", main, vec![]), vec![], &works.into(), "DOM");
        let shown: Vec<_> = lines
            .iter()
            .map(|l| {
                (
                    l.id.as_str(),
                    l.total,
                    l.from.unwrap().timestamp() / 3600,
                    l.merged_at.unwrap().timestamp() / 3600,
                )
            })
            .collect();
        assert_eq!(shown, [("e", 1, 100, 100), ("c", 2, 8, 10)]);
        assert_eq!(brought.get("a").map(String::as_str), Some("c"));
        assert_eq!(brought.get("b"), None);
    }

    #[test]
    fn a_computer_adds_only_what_the_newest_one_cannot_know() {
        let works = HashMap::new();
        let seen = |others: Vec<Told>, own: Vec<(bool, Commit)>| {
            let first = told("PC", vec![commit("b", 2), commit("a", 1)], own);
            let (_, lines, _) = lines(first, others, &works, "DOM");
            let shown = lines
                .into_iter()
                .map(|l| (l.commits[0].sha.clone(), l.computer.map(|c| c.name)));
            shown.collect::<Vec<_>>()
        };
        let mac = |server, sha, hour| {
            vec![told(
                "Mac",
                vec![commit("a", 1)],
                vec![(server, commit(sha, hour))],
            )]
        };
        assert_eq!(
            seen(mac(false, "c", 3), vec![]),
            [("c".into(), Some("Mac".into()))]
        );
        assert!(
            seen(mac(true, "c", 3), vec![]).is_empty(),
            "removed on the server"
        );
        assert!(seen(mac(false, "b", 2), vec![]).is_empty(), "merged since");
        let further = seen(mac(false, "d", 4), vec![(true, commit("c", 3))]);
        assert_eq!(further, [("d".into(), Some("Mac".into()))]);
    }
}
