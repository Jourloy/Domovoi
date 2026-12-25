//! One report per observed issue revision. Only a complete set of scores can move a stage or, for a review, a status.
use crate::{
    App, E, J, P, R,
    auth::{Role, Viewer, access},
    builds, comments, issues, models, videos,
};
use axum::{Json, extract::State};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::{
    collections::{HashMap, HashSet},
    sync::LazyLock,
};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
pub(crate) struct Criterion {
    name: String,
    check: String,
}

pub(crate) static CRITERIA: LazyLock<HashMap<String, Vec<Criterion>>> =
    LazyLock::new(|| serde_json::from_str(include_str!("criteria.json")).unwrap());

#[derive(Deserialize, Serialize)]
struct Score {
    name: String,
    score: u8,
    reason: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Evaluation {
    kind: String,
    updated_at: DateTime<Utc>,
    scores: Vec<Score>,
}

/// The bar of a review step: `minimum` holds each score to it, otherwise their average is.
#[derive(Clone, Copy)]
struct Bar {
    score: f32,
    minimum: bool,
}

impl Bar {
    fn reached(self, scores: &[u8]) -> bool {
        if self.minimum {
            scores
                .iter()
                .all(|&s| f64::from(s) * 10.0 >= (f64::from(self.score) * 10.0).round())
        } else {
            // The bar has a tenth at most: compare in tenths, so 7.35 rounds the same way it is shown.
            let average = scores.iter().map(|&s| f64::from(s)).sum::<f64>() / scores.len() as f64;
            (average * 10.0).round() >= (f64::from(self.score) * 10.0).round()
        }
    }
}

pub(crate) struct Report {
    updated_at: DateTime<Utc>,
    pub passed: bool,
    pub body: String,
    data: Value,
    marks: Vec<u8>,
}

impl Report {
    pub(crate) fn marks(&self) -> &[u8] {
        &self.marks
    }
}

/// Whether `marks` reach `score`: each of them with `minimum`, otherwise their average.
pub(crate) fn reaches(marks: &[u8], score: f32, minimum: bool) -> bool {
    Bar { score, minimum }.reached(marks)
}

impl Evaluation {
    /// `bar` is the bar of the review step: below it the work goes back, without it nothing does. A model is held to the
    /// bar of its project's auto-accept, without one to every score above 8.
    fn report(&self, bar: Option<Bar>) -> R<Report> {
        let scores = &self.scores;
        let title = match self.kind.as_str() {
            "model" => "3D model evaluation",
            "video" => "Brief evaluation",
            "video_check" => "Video analysis",
            "build" => "Build evaluation",
            "project" => "Project evaluation",
            "review" => "Issue evaluation",
            _ => return Err(E::Bad("Unknown kind of evaluation.")),
        };
        let mut names = HashSet::new();
        let valid = scores.iter().all(|s| {
            s.score <= 10
                && !s.name.trim().is_empty()
                && s.name.chars().count() <= 80
                && names.insert(s.name.trim().to_lowercase())
                && !s.reason.trim().is_empty()
                && s.reason.chars().count() <= 500
        });
        let complete = match CRITERIA.get(&self.kind) {
            // With a focus of the owner's the evaluator chooses the criteria, and older apps always do.
            Some(list) if self.kind != "project" => list
                .iter()
                .map(|c| &c.name)
                .eq(scores.iter().map(|s| &s.name)),
            _ => (3..=8).contains(&scores.len()),
        };
        if !valid || !complete {
            return Err(E::Bad(
                "Each criterion needs one score from 0 to 10 with a short explanation.",
            ));
        }
        let average = scores.iter().map(|s| s.score as f64).sum::<f64>() / scores.len() as f64;
        let review = self.kind == "review";
        let bar = bar.filter(|_| review || self.kind == "model");
        let marks: Vec<u8> = scores.iter().map(|s| s.score).collect();
        let passed = match bar {
            Some(bar) => bar.reached(&marks),
            None if review => true,
            None => scores.iter().all(|s| s.score > 8),
        };
        let verdict = if review && bar.is_none() {
            "Report"
        } else if passed {
            "Good result"
        } else {
            "Needs work"
        };
        let rule = match bar {
            Some(Bar {
                score,
                minimum: true,
            }) => format!(
                "The threshold is at least {} for every score.",
                score_text(f64::from(score))
            ),
            Some(Bar { score, .. }) => format!(
                "The threshold is an average of at least {}.",
                score_text(f64::from(score))
            ),
            None if review => "The evaluation step has no threshold, so the work moves on.".into(),
            None => "For a good result every score must be above 8.".into(),
        };
        let mut body = format!(
            "**{title} · {verdict}**\n\nAverage score {} out of 10. {rule}\n",
            score_text(average)
        );
        // Keep the rubric order, including when agents finish out of order.
        for s in scores {
            let name = s.name.split_whitespace().collect::<Vec<_>>().join(" ");
            let reason = s.reason.split_whitespace().collect::<Vec<_>>().join(" ");
            body.push_str(&format!("\n- **{name} · {}/10** — {reason}", s.score));
        }
        if !passed {
            let first = scores.iter().min_by_key(|s| s.score).unwrap();
            body.push_str(&format!(
                "\n\nStart by checking “{}” ({} out of 10).",
                first.name.trim(),
                first.score
            ));
        }
        Ok(Report {
            updated_at: self.updated_at,
            passed,
            marks,
            body,
            data: if review || bar.is_some() {
                json!({
                    "kind": self.kind,
                    "scores": scores,
                    "threshold": bar.map(|b| b.score),
                    "rule": bar.map(|b| if b.minimum { "minimum" } else { "average" }),
                })
            } else {
                json!({"kind": self.kind, "scores": scores})
            },
        })
    }
}

fn score_text(value: f64) -> String {
    format!("{value:.1}")
}

impl Report {
    /// Lock the issue after its stage, in the same order as ordinary transitions.
    pub async fn post(
        &self,
        conn: &mut PgConnection,
        id: Uuid,
        actor: Uuid,
        question: Option<&str>,
    ) -> R<()> {
        let fresh = sqlx::query("SELECT id FROM issues WHERE id = $1 AND updated_at = $2 AND question_id IS NULL FOR UPDATE")
            .bind(id).bind(self.updated_at).fetch_optional(&mut *conn).await?;
        if fresh.is_none() {
            return Err(E::Conflict(
                "The issue has already changed. Evaluate it again.",
            ));
        }
        let mut body = self.body.clone();
        let mut data = self.data.clone();
        if let Some(note) = question {
            body.push_str("\n\n");
            body.push_str(note);
            data["note"] = json!(note);
        }
        let comment =
            comments::insert(conn, id, actor, &body, None, question.is_some().into()).await?;
        sqlx::query("UPDATE comments SET evaluation = true, report = $2 WHERE id = $1")
            .bind(comment)
            .bind(data)
            .execute(conn)
            .await?;
        Ok(())
    }
}

/// The project's path: its own one, or the common one of the workspace. `$1` is the project.
pub(crate) const PATH_OF: &str = "w.workspace_id = (SELECT workspace_id FROM projects WHERE id = $1)
    AND w.project_id IS NOT DISTINCT FROM (SELECT CASE WHEN own_path THEN id END FROM projects WHERE id = $1)";

/// The status the enabled agent takes its work from in the project's path, the first one when there are more: of its own
/// step, or of the one that is for whoever does the issue.
pub(crate) async fn agent_status(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Option<Uuid>,
    agent: Option<Uuid>,
) -> R<Uuid> {
    let project = project.ok_or(E::Bad("Choose a project to evaluate."))?;
    sqlx::query_scalar(&format!(
        "SELECT w.status_id FROM workflow_steps w
         JOIN agent_settings s ON s.agent_id = $2 AND s.enabled
         JOIN users u ON u.id = $2 AND u.disabled_at IS NULL AND u.workspace_id = $3
         JOIN statuses st ON st.id = w.status_id
         WHERE {PATH_OF} AND w.kind = 'work' AND (w.who = 'performer' OR step_agent(w.who, w.agent_id, $3, $1) = $2)
         ORDER BY w.who IS NOT DISTINCT FROM 'performer', st.position LIMIT 1"
    ))
    .bind(project)
    .bind(agent)
    .bind(workspace)
    .fetch_optional(conn)
    .await?
    .ok_or(E::Bad(
        "Choose an enabled agent that has a work step in the project's issue path.",
    ))
}

async fn project(
    conn: &mut PgConnection,
    workspace: Uuid,
    id: Uuid,
    actor: Uuid,
    report: &Report,
) -> R<()> {
    let (status, from, done, to, project): (Uuid, String, Uuid, String, Uuid) = sqlx::query_as(
        "SELECT i.status_id, s.name, d.id, d.name, p.id FROM issues i
         JOIN statuses s ON s.id = i.status_id
         JOIN statuses d ON d.workspace_id = i.workspace_id AND d.type = 'completed'
         JOIN projects p ON p.id = i.project_id AND p.agents
         WHERE i.id = $1 AND i.evaluate_project AND i.assignee_id = $2
         ORDER BY d.position LIMIT 1 FOR UPDATE OF i",
    )
    .bind(id)
    .bind(actor)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(E::Forbidden)?;
    if status != agent_status(conn, workspace, Some(project), Some(actor)).await? {
        return Err(E::Conflict("The issue is already in another status."));
    }
    report.post(conn, id, actor, None).await?;
    sqlx::query(
        "INSERT INTO project_assessments (project_id, issue_id, scores) VALUES ($1, $2, $3)",
    )
    .bind(project)
    .bind(id)
    .bind(&report.data["scores"])
    .execute(&mut *conn)
    .await?;
    sqlx::query(&format!(
        "UPDATE issues SET status_id = $2, {} WHERE id = $1",
        issues::stamps("'completed'")
    ))
    .bind(id)
    .bind(done)
    .execute(&mut *conn)
    .await?;
    issues::record(conn, id, actor, "status", Some(from), Some(to)).await
}

/// Only an ordinary task is reviewed: videos, models, builds, goals, project assessments and measurements have their
/// own way.
const REVIEWED: &str = "NOT i.is_goal AND NOT i.evaluate_project AND NOT i.measure
    AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.issue_id = i.id)
    AND NOT EXISTS (SELECT 1 FROM models m WHERE m.issue_id = i.id)
    AND NOT EXISTS (SELECT 1 FROM project_builds b WHERE b.issue_id = i.id)";

/// The review step of the issue's status in the path of its project, taken by `$2`.
const STEP: &str = "JOIN projects p ON p.id = i.project_id AND p.agents
    JOIN workflow_steps w ON w.kind = 'review' AND w.status_id = i.status_id AND w.workspace_id = i.workspace_id
         AND step_agent(w.who, w.agent_id, i.workspace_id, i.project_id) = $2
         AND w.project_id IS NOT DISTINCT FROM (CASE WHEN p.own_path THEN p.id END)";

/// The step's bar, read before the report is made: the report says what it was measured against.
async fn threshold(conn: &mut PgConnection, id: Uuid, actor: Uuid) -> R<Option<Bar>> {
    let row: Option<(Option<f32>, String)> = sqlx::query_as(&format!(
        "SELECT w.review_threshold, w.review_rule FROM issues i {STEP} WHERE i.id = $1"
    ))
    .bind(id)
    .bind(actor)
    .fetch_optional(conn)
    .await?;
    Ok(row.and_then(|(score, rule)| {
        score.map(|score| Bar {
            score,
            minimum: rule == "minimum",
        })
    }))
}

/// The bar of the auto-accept of the model's project: the check takes or sends back the model by it.
async fn model_bar(conn: &mut PgConnection, id: Uuid) -> R<Option<Bar>> {
    let row: Option<(Option<String>, Option<f32>)> = sqlx::query_as(
        "SELECT w.auto_accept, w.auto_threshold FROM issues i JOIN model_workflows w ON w.project_id = i.project_id
         WHERE i.id = $1",
    )
    .bind(id)
    .fetch_optional(conn)
    .await?;
    Ok(row.and_then(|(rule, score)| {
        score.map(|score| Bar {
            score,
            minimum: rule.as_deref() == Some("minimum"),
        })
    }))
}

/// The review step of the project's path has scored a task. Work up to the step's bar goes on. Work below it goes
/// back: an agent's to the agent's work step when the step says so, any other to the return status. Once the step's
/// returns are spent, the evaluator asks a person instead and the task stays where it is.
async fn review(
    conn: &mut PgConnection,
    workspace: Uuid,
    id: Uuid,
    actor: Uuid,
    report: &Report,
) -> R<()> {
    type Found = (String, Option<Uuid>, i32, i32, Uuid, Uuid, bool, Uuid);
    let (from, assignee, returns, limit, to, back, agent_back, project): Found =
        sqlx::query_as(&format!(
            "SELECT s.name, i.assignee_id, i.review_returns, w.review_returns, w.to_id, w.return_id, w.agent_back, p.id
             FROM issues i JOIN statuses s ON s.id = i.status_id {STEP}
             WHERE i.id = $1 AND i.workspace_id = $3 AND {REVIEWED} FOR UPDATE OF i"
        ))
        .bind(id)
        .bind(actor)
        .bind(workspace)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(E::Conflict("The issue is no longer waiting for an evaluation."))?;
    if !report.passed && returns >= limit {
        let note = match returns {
            0 => "The evaluation step does not send work back. Move the issue on or send it back yourself.".into(),
            n => format!(
                "The issue has already been sent back {n} {}, and the evaluation step allows no more. Move it on or send it back yourself.",
                if n == 1 { "time" } else { "times" }
            ),
        };
        return report.post(conn, id, actor, Some(&note)).await;
    }
    report.post(conn, id, actor, None).await?;
    let target = if report.passed {
        to
    } else {
        // An agent with a step to take work from gets it back there; anyone else's work goes to the return status.
        match agent_back {
            true => agent_status(conn, workspace, Some(project), assignee)
                .await
                .unwrap_or(back),
            false => back,
        }
    };
    let (name, kind): (String, String) =
        sqlx::query_as("SELECT name, type FROM statuses WHERE id = $1")
            .bind(target)
            .fetch_one(&mut *conn)
            .await?;
    sqlx::query(&format!(
        "UPDATE issues SET status_id = $2, review_returns = review_returns + $3, {}, updated_at = now()
         WHERE id = $1",
        issues::stamps("$4")
    ))
    .bind(id)
    .bind(target)
    .bind(i32::from(!report.passed))
    .bind(&kind)
    .execute(&mut *conn)
    .await?;
    issues::record(conn, id, actor, "status", Some(from), Some(name)).await
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Assessment {
    id: Uuid,
    created_at: DateTime<Utc>,
    /// None: the issue is deleted.
    identifier: Option<String>,
    title: Option<String>,
    scores: Value,
}

/// The assessments of a project, the last one first.
pub async fn assessments(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let assessments: Vec<Assessment> = sqlx::query_as(
        "SELECT a.id, a.created_at, w.key || '-' || i.number AS identifier, i.title, a.scores
         FROM project_assessments a
         JOIN projects p ON p.id = a.project_id AND p.workspace_id = $1 AND p.archived_at IS NULL
         JOIN workspaces w ON w.id = p.workspace_id
         LEFT JOIN issues i ON i.id = a.issue_id
         WHERE a.project_id = $2 ORDER BY a.created_at DESC LIMIT 50",
    )
    .bind(ws.id)
    .bind(project)
    .fetch_all(&app.pool)
    .await?;
    // Those that went by the same criteria can be compared.
    let criteria: Vec<&str> = CRITERIA["project"]
        .iter()
        .map(|c| c.name.as_str())
        .collect();
    Ok(Json(
        json!({ "criteria": criteria, "assessments": assessments }),
    ))
}

pub async fn submit(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<Evaluation>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let bar = match input.kind.as_str() {
        "review" => threshold(&mut tx, id, viewer.id).await?,
        "model" => model_bar(&mut tx, id).await?,
        _ => None,
    };
    let report = input.report(bar)?;
    match input.kind.as_str() {
        "model" => models::evaluate(&mut tx, id, viewer.id, &report).await?,
        "video" => videos::evaluate(&mut tx, id, viewer.id, &report, "brief_review").await?,
        "video_check" => videos::evaluate(&mut tx, id, viewer.id, &report, "video_check").await?,
        "build" => builds::evaluate(&mut tx, id, viewer.id, &report).await?,
        "review" => review(&mut tx, ws.id, id, viewer.id, &report).await?,
        _ => project(&mut tx, ws.id, id, viewer.id, &report).await?,
    }
    tx.commit().await?;
    Ok(Json(json!({"passed":report.passed})))
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn average(score: f32) -> Option<Bar> {
        Some(Bar {
            score,
            minimum: false,
        })
    }

    #[test]
    fn every_fixed_criterion_must_pass() {
        for (kind, count) in [("model", 7), ("video", 5), ("video_check", 5), ("build", 6)] {
            let mut evaluation = Evaluation {
                kind: kind.into(),
                updated_at: Utc::now(),
                scores: CRITERIA[kind]
                    .iter()
                    .map(|c| Score {
                        name: c.name.clone(),
                        score: 10,
                        reason: "Checked".into(),
                    })
                    .collect(),
            };
            assert_eq!(evaluation.scores.len(), count);
            // Only a model has a bar of its own, the auto-accept of its project; without one each score is above 8.
            let five = Some(Bar {
                score: 5.0,
                minimum: true,
            });
            for score in 0..=10 {
                evaluation.scores[0].score = score;
                assert_eq!(evaluation.report(None).unwrap().passed, score > 8);
                let held = if kind == "model" {
                    score >= 5
                } else {
                    score > 8
                };
                assert_eq!(evaluation.report(five).unwrap().passed, held);
            }
            evaluation.scores.swap(0, 1);
            assert!(evaluation.report(None).is_err());
            evaluation.scores.pop();
            assert!(evaluation.report(None).is_err());
        }
    }

    #[test]
    fn project_requires_distinct_explained_scores() {
        let mut evaluation = Evaluation {
            kind: "project".into(),
            updated_at: Utc::now(),
            scores: vec![],
        };
        for id in 1..=9 {
            evaluation.scores.push(Score {
                name: id.to_string(),
                score: 9,
                reason: "OK".into(),
            });
            assert_eq!(evaluation.report(None).is_ok(), (3..=8).contains(&id));
        }
        evaluation.scores.pop();
        evaluation.scores[0].score = 11;
        assert!(evaluation.report(None).is_err());
        evaluation.scores[0].score = 10;
        evaluation.scores[0].name = " 2 ".into();
        assert!(evaluation.report(None).is_err());
        evaluation.scores[0].name = "1".into();
        evaluation.scores[0].reason.clear();
        assert!(evaluation.report(None).is_err());
    }

    #[test]
    fn review_compares_the_average_with_the_step_bar() {
        let evaluation = Evaluation {
            kind: "review".into(),
            updated_at: Utc::now(),
            scores: [9, 7, 6]
                .into_iter()
                .enumerate()
                .map(|(i, score)| Score {
                    name: format!("Criterion {i}"),
                    score,
                    reason: "Checked".into(),
                })
                .collect(),
        };
        // 7.33 is shown as 7.3: the bar compares the same.
        assert!(evaluation.report(average(7.3)).unwrap().passed);
        assert!(!evaluation.report(average(7.4)).unwrap().passed);
        let report = evaluation.report(None).unwrap();
        assert!(report.passed, "without a bar the evaluator only reports");
        assert!(report.body.contains("The evaluation step has no threshold"));
        assert_eq!(report.data["threshold"], Value::Null);
        assert_eq!(
            evaluation.report(average(8.0)).unwrap().data["threshold"],
            json!(8.0)
        );
        assert_eq!(report.data["rule"], Value::Null);
        assert_eq!(
            evaluation.report(average(8.0)).unwrap().data["rule"],
            json!("average")
        );
    }

    #[test]
    fn review_by_minimum_holds_each_score_to_the_bar() {
        let evaluation = Evaluation {
            kind: "review".into(),
            updated_at: Utc::now(),
            scores: [9, 7, 6]
                .into_iter()
                .enumerate()
                .map(|(i, score)| Score {
                    name: format!("Criterion {i}"),
                    score,
                    reason: "Checked".into(),
                })
                .collect(),
        };
        let minimum = |score| {
            evaluation.report(Some(Bar {
                score,
                minimum: true,
            }))
        };
        // The average 7.3 is above 6.5, but one score is not.
        assert!(!minimum(6.5).unwrap().passed);
        assert!(minimum(6.0).unwrap().passed);
        let report = minimum(6.0).unwrap();
        assert!(report.body.contains("at least 6.0 for every score"));
        assert_eq!(report.data["rule"], json!("minimum"));
    }
}
