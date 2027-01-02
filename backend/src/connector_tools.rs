//! The tools of `connector.rs`: what an assistant without an app of its own can do. Agents and people get them at
//! `/api/v1/mcp` too, next to the tools of `mcp.rs`. Their names, descriptions and arguments
//! are in `connector.json`, and each does here what the same command does in `desktop/src/commands.js`, but without a folder
//! on a computer: files come and go by links or as they are.
//!
//! A tool never touches the database. It asks the routes of the API, where `assistants::guard` checks every request.

use crate::{App, assistants::Pass, outside};
use axum::{
    Router,
    body::{Body, to_bytes},
    http::{
        HeaderValue, Method, Request, StatusCode,
        header::{AUTHORIZATION, CONTENT_TYPE},
    },
};
use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::{DateTime, NaiveDate, SecondsFormat, Utc};
use reqwest::Url;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::{collections::BTreeMap, sync::LazyLock, time::Duration};
use tower::ServiceExt;
use uuid::Uuid;

/// What an answer of the API may take before a tool shortens it.
const MAX_ANSWER: usize = 16 * 1024 * 1024;
/// What an assistant gets at once: the clients cut longer results themselves, without a word.
const MAX_TEXT: usize = 100_000;
const MAX_PICTURE: usize = 3 * 1024 * 1024;
const MAX_FETCHED: usize = 25 * 1024 * 1024;
const SHOWN_COMMENTS: usize = 60;
const NOTHING: &str = "Nothing to change: give at least one field.";

/// What a tool tells the assistant when it cannot do the job.
#[derive(Debug)]
pub struct Fail(pub String);

fn fail(message: impl Into<String>) -> Fail {
    Fail(message.into())
}

/* ---------- The list ---------- */

pub struct Tool {
    name: String,
    pub reads: bool,
    schema: Value,
    /// As MCP lists it.
    described: Value,
}

#[derive(Deserialize)]
struct Written {
    /// Arguments that several tools have.
    args: BTreeMap<String, Value>,
    tools: Vec<WrittenTool>,
}

#[derive(Deserialize)]
struct WrittenTool {
    name: String,
    title: String,
    about: String,
    #[serde(default)]
    reads: bool,
    /// Changes or removes what was there.
    #[serde(default)]
    destroys: bool,
    /// Reaches beyond Domovoi.
    #[serde(default)]
    open: bool,
    /// Arguments ChatGPT puts files of the chat into.
    #[serde(default)]
    files: Vec<String>,
    #[serde(default)]
    needs: Vec<String>,
    /// null: as in `args` above; a string: with this description; an object: with these fields, null takes one away.
    #[serde(default)]
    args: Map<String, Value>,
}

static TOOLS: LazyLock<Vec<Tool>> = LazyLock::new(|| {
    let written: Written =
        serde_json::from_str(include_str!("connector.json")).expect("connector.json");
    let Written { args, tools } = written;
    tools
        .into_iter()
        .map(|tool| described(&args, tool))
        .collect()
});

fn described(common: &BTreeMap<String, Value>, tool: WrittenTool) -> Tool {
    let mut properties = Map::new();
    for (name, own) in tool.args {
        let mut schema = common.get(&name).cloned().unwrap_or(json!({}));
        match own {
            Value::String(about) => schema["description"] = about.into(),
            Value::Object(fields) => {
                for (field, value) in fields {
                    schema[field] = value;
                }
            }
            _ => {}
        }
        properties.insert(name, without_nulls(schema));
    }
    let schema = json!({"type": "object", "properties": properties, "required": tool.needs, "additionalProperties": false});
    // ChatGPT takes from here which tools need the owner's permission to write.
    let security =
        json!([{"type": "oauth2", "scopes": [if tool.reads { "read" } else { "write" }]}]);
    let mut meta = json!({"securitySchemes": security});
    if !tool.files.is_empty() {
        meta["openai/fileParams"] = json!(tool.files);
    }
    let described = json!({
        "name": tool.name,
        "title": tool.title,
        "description": tool.about,
        "inputSchema": schema,
        "annotations": {
            "title": tool.title,
            "readOnlyHint": tool.reads,
            "destructiveHint": tool.destroys,
            "openWorldHint": tool.open,
        },
        "securitySchemes": security,
        "_meta": meta,
    });
    Tool {
        name: tool.name,
        reads: tool.reads,
        schema,
        described,
    }
}

pub fn list(read_only: bool) -> Vec<&'static Value> {
    TOOLS
        .iter()
        .filter(|tool| tool.reads || !read_only)
        .map(|tool| &tool.described)
        .collect()
}

/// Tools `mcp.rs` has under names of its own, and `fetch`, which only ChatGPT looks for.
const TWINS: &[&str] = &[
    "fetch",
    "list_issues",
    "get_issue",
    "create_issue",
    "update_issue",
    "add_comment",
    "edit_comment",
    "prepare_upload",
    "finish_upload",
    "list_telegram_channels",
    "get_telegram_members",
    "list_posts",
    "get_post",
    "list_post_comments",
    "create_post",
    "update_post",
    "submit_post",
    "unpublish_post",
    "return_post",
    "retry_post",
    "delete_post",
    "repeat_post",
];

/// What agents and people get at `/api/v1/mcp` besides the tools of `mcp.rs`. They do not sign in with OAuth there.
pub fn others() -> impl Iterator<Item = Value> {
    TOOLS
        .iter()
        .filter(|tool| !TWINS.contains(&tool.name.as_str()))
        .map(|tool| {
            let mut described = tool.described.clone();
            if let Value::Object(fields) = &mut described {
                fields.retain(|name, _| !["securitySchemes", "_meta"].contains(&name.as_str()));
            }
            described
        })
}

pub fn other(name: &str) -> Option<&'static Tool> {
    find(name).filter(|_| !TWINS.contains(&name))
}

pub fn find(name: &str) -> Option<&'static Tool> {
    TOOLS.iter().find(|tool| tool.name == name)
}

/* ---------- Arguments ---------- */

fn is_of(value: &Value, schema: &Value) -> bool {
    match schema["type"].as_str() {
        Some("string") => value.is_string(),
        Some("integer") => value.is_i64() || value.is_u64(),
        Some("boolean") => value.is_boolean(),
        Some("object") => value.is_object(),
        Some("array") => value
            .as_array()
            .is_some_and(|items| items.iter().all(|item| is_of(item, &schema["items"]))),
        _ => true,
    }
}

/// Clients do not always check the arguments themselves. Without the nulls some send for what they leave out.
fn checked(tool: &Tool, given: &Value) -> Result<Args, Fail> {
    let args: Map<String, Value> = match given {
        Value::Null => Map::new(),
        Value::Object(args) => args
            .iter()
            .filter(|(_, value)| !value.is_null())
            .map(|(name, value)| (name.clone(), value.clone()))
            .collect(),
        _ => return Err(fail("The arguments have to be an object.")),
    };
    let properties = tool.schema["properties"].as_object();
    for (name, value) in &args {
        let Some(schema) = properties.and_then(|properties| properties.get(name)) else {
            let known: Vec<&str> = properties
                .into_iter()
                .flat_map(|properties| properties.keys())
                .map(String::as_str)
                .collect();
            let known = if known.is_empty() {
                "none".into()
            } else {
                known.join(", ")
            };
            return Err(fail(format!(
                "There is no argument \"{name}\". Choose from: {known}."
            )));
        };
        if !is_of(value, schema) {
            let kind = schema["type"].as_str().unwrap_or_default();
            return Err(fail(format!("\"{name}\" has to be of type {kind}.")));
        }
        if let Some(of) = schema["enum"].as_array()
            && !of.contains(value)
        {
            let of: Vec<&str> = of.iter().filter_map(Value::as_str).collect();
            return Err(fail(format!("\"{name}\" is one of: {}.", of.join(", "))));
        }
    }
    let needs = tool.schema["required"].as_array().into_iter().flatten();
    for name in needs.filter_map(Value::as_str) {
        if !args.contains_key(name) {
            return Err(fail(format!("\"{name}\" is missing.")));
        }
    }
    Ok(Args(args))
}

struct Args(Map<String, Value>);

impl Args {
    fn text(&self, name: &str) -> Option<&str> {
        self.0.get(name).and_then(Value::as_str)
    }

    /// Of an argument the tool cannot do without: `checked` has seen it.
    fn need(&self, name: &str) -> &str {
        self.text(name).unwrap_or_default()
    }

    fn list(&self, name: &str) -> Option<Vec<&str>> {
        let items = self.0.get(name)?.as_array()?;
        Some(items.iter().filter_map(Value::as_str).collect())
    }

    fn value(&self, name: &str) -> Option<Value> {
        self.0.get(name).cloned()
    }

    fn flag(&self, name: &str) -> bool {
        self.0.get(name) == Some(&Value::Bool(true))
    }

    /// A text, where "none" clears the field.
    fn or_none(&self, name: &str) -> Option<Value> {
        self.text(name).map(|value| match value {
            "none" => Value::Null,
            value => value.into(),
        })
    }

    /// A time with its zone, where "none" clears it.
    fn moment(&self, name: &str) -> Result<Option<Value>, Fail> {
        match self.or_none(name) {
            Some(Value::String(at)) => match DateTime::parse_from_rfc3339(&at) {
                Ok(_) => Ok(Some(at.into())),
                Err(_) => Err(fail(format!(
                    "\"{name}\" is a time with its zone, like 2026-12-01T10:00:00Z."
                ))),
            },
            other => Ok(other),
        }
    }

    fn json(&self, name: &str) -> Result<Option<Value>, Fail> {
        match self.or_none(name) {
            Some(Value::String(text)) => serde_json::from_str(&text)
                .map(Some)
                .map_err(|_| fail(format!("\"{name}\" has to be JSON or none."))),
            other => Ok(other),
        }
    }
}

/// The fields that are given; a null among them stays.
fn fields<const N: usize>(given: [(&str, Option<Value>); N]) -> Map<String, Value> {
    given
        .into_iter()
        .filter_map(|(name, value)| Some((name.to_owned(), value?)))
        .collect()
}

fn something(fields: Map<String, Value>) -> Result<Value, Fail> {
    if fields.is_empty() {
        return Err(fail(NOTHING));
    }
    Ok(fields.into())
}

/* ---------- The API ---------- */

/// What the tools of one request work with.
pub struct Reach<'a> {
    pub app: &'a App,
    pub api: Router,
    /// The address of the workspace in the API.
    pub base: String,
    /// The same on the site.
    pub page: String,
    /// The name of whoever asks.
    pub name: String,
    pub read_only: bool,
    pub who: Who,
}

/// In whose name the tools ask the API.
pub enum Who {
    /// An assistant that `connector.rs` has let in.
    Assistant(Pass),
    /// An agent or a person, by what they have signed in with themselves.
    Key(HeaderValue),
}

/// One part of an address, whatever the assistant has sent for it.
fn part(value: &str) -> String {
    let mut out = String::new();
    for byte in value.trim().bytes() {
        if byte.is_ascii_alphanumeric() || b"-_~".contains(&byte) {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn with_query(path: &str, query: &[(&str, Option<String>)]) -> String {
    let given = query
        .iter()
        .filter_map(|(name, value)| Some((*name, value.as_deref()?)));
    let url = Url::parse_with_params("http://localhost", given);
    match url.as_ref().ok().and_then(Url::query) {
        Some(query) if !query.is_empty() => format!("{path}?{query}"),
        _ => path.to_owned(),
    }
}

impl Reach<'_> {
    async fn ask(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, Fail> {
        let mut request = Request::builder()
            .method(method)
            .uri(format!("{}{path}", self.base))
            .header(CONTENT_TYPE, "application/json")
            .body(body.map_or_else(Body::empty, |body| Body::from(body.to_string())))
            .map_err(|_| fail("Invalid request."))?;
        match &self.who {
            Who::Assistant(pass) => {
                request.extensions_mut().insert(pass.clone());
            }
            Who::Key(key) => {
                request.headers_mut().insert(AUTHORIZATION, key.clone());
            }
        }
        let Ok(answer) = self.api.clone().oneshot(request).await;
        let status = answer.status();
        let bytes = to_bytes(answer.into_body(), MAX_ANSWER)
            .await
            .map_err(|_| fail("The answer is too long. Ask for less."))?;
        let value: Value = serde_json::from_slice(&bytes).unwrap_or_default();
        if status.is_success() {
            return Ok(value);
        }
        let message = value["message"]
            .as_str()
            .unwrap_or("Could not complete the request.");
        Err(fail(match value["details"].as_str() {
            Some(details) if !details.is_empty() => format!("{message} {details}"),
            _ => message.to_owned(),
        }))
    }

    pub async fn get(&self, path: &str) -> Result<Value, Fail> {
        self.ask(Method::GET, path, None).await
    }

    async fn post(&self, path: &str, body: impl Into<Value>) -> Result<Value, Fail> {
        self.ask(Method::POST, path, Some(body.into())).await
    }

    async fn patch(&self, path: &str, body: impl Into<Value>) -> Result<Value, Fail> {
        self.ask(Method::PATCH, path, Some(body.into())).await
    }

    async fn delete(&self, path: &str, id: &str) -> Result<Value, Fail> {
        self.ask(Method::DELETE, path, None).await?;
        Ok(json!({ "deleted": id }))
    }

    async fn workspace(&self) -> Result<Value, Fail> {
        self.get("").await
    }

    /// The id of the project of an argument. Without one the API takes the only project there is, or asks to name it.
    async fn project(&self, args: &Args) -> Result<Option<Value>, Fail> {
        match args.text("project") {
            Some(name) => {
                let workspace = self.workspace().await?;
                Ok(Some(by_name(&workspace["projects"], name, "project")?))
            }
            None => Ok(None),
        }
    }

    /// The project of what cannot be without one: the only one there is, when it is not named.
    async fn place(&self, args: &Args) -> Result<Value, Fail> {
        if let Some(project) = self.project(args).await? {
            return Ok(project);
        }
        let projects = self.workspace().await?["projects"].take();
        match projects.as_array().map(Vec::as_slice) {
            Some([only]) => Ok(only["id"].clone()),
            _ => Err(fail(format!(
                "Say which project it is. Choose from: {}.",
                names(&projects).join(", ")
            ))),
        }
    }

    async fn channels(&self, args: &Args, name: &str) -> Result<Option<Vec<Value>>, Fail> {
        let given = match (args.text(name), args.list(name)) {
            (Some(one), _) => vec![one],
            (_, Some(many)) => many,
            _ => return Ok(None),
        };
        let known = self.get("/telegram").await?["channels"].take();
        let handle = |channel: &Value| channel["username"].as_str().map(|name| format!("@{name}"));
        let found = given.into_iter().map(|asked| {
            items(&known)
                .find(|channel| {
                    channel["id"] == asked
                        || same(channel["title"].as_str(), asked)
                        || same(handle(channel).as_deref(), asked)
                })
                .map(|channel| channel["id"].clone())
                .ok_or_else(|| {
                    let known: Vec<String> = items(&known)
                        .filter_map(|c| handle(c).or(c["title"].as_str().map(str::to_owned)))
                        .collect();
                    unknown("Telegram channel", asked, &known)
                })
        });
        found.collect::<Result<_, _>>().map(Some)
    }

    fn url(&self, id: &Value) -> String {
        format!("{}/issue/{}", self.page, id.as_str().unwrap_or_default())
    }

    async fn comments(&self, id: &str) -> Result<Value, Fail> {
        let comments = self.get(&format!("/issues/{}/comments", part(id))).await?;
        let all: Vec<&Value> = items(&comments["comments"]).collect();
        let earlier = all.len().saturating_sub(SHOWN_COMMENTS);
        let mut shown: Vec<Value> = all[earlier..].iter().map(|c| remark(c)).collect();
        if earlier > 0 {
            shown.insert(0, json!(format!("{earlier} earlier comments are left out")));
        }
        Ok(shown.into())
    }

    async fn files(&self, id: &str) -> Result<Value, Fail> {
        let files = self
            .get(&format!("/issues/{}/attachments", part(id)))
            .await?;
        Ok(items(&files["attachments"]).map(file_now).collect())
    }
}

fn items(list: &Value) -> impl Iterator<Item = &Value> {
    list.as_array().into_iter().flatten()
}

fn same(a: Option<&str>, b: &str) -> bool {
    a.is_some_and(|a| a.to_lowercase() == b.trim().to_lowercase())
}

fn unknown(what: &str, name: &str, known: &[String]) -> Fail {
    let known = if known.is_empty() {
        "none yet".to_owned()
    } else {
        known.join(", ")
    };
    fail(format!(
        "There is no {what} \"{name}\". Choose from: {known}."
    ))
}

/// The id of what has the name.
fn by_name(list: &Value, name: &str, what: &str) -> Result<Value, Fail> {
    items(list)
        .find(|item| same(item["name"].as_str(), name))
        .map(|item| item["id"].clone())
        .ok_or_else(|| unknown(what, name, &names(list)))
}

fn names(list: &Value) -> Vec<String> {
    items(list)
        .filter_map(|item| item["name"].as_str().map(str::to_owned))
        .collect()
}

/// What is not there takes no place in an answer.
fn without_nulls(value: Value) -> Value {
    match value {
        Value::Object(fields) => fields
            .into_iter()
            .filter(|(_, value)| !value.is_null())
            .map(|(name, value)| (name, without_nulls(value)))
            .collect(),
        Value::Array(items) => items.into_iter().map(without_nulls).collect(),
        value => value,
    }
}

/* ---------- What an answer shows ---------- */

fn file_now(f: &Value) -> Value {
    json!({"attachment": f["id"], "file": f["fileName"], "type": f["contentType"], "size": f["size"], "by": f["author"]["name"]})
}

fn brief(reach: &Reach, i: &Value) -> Value {
    let blocked: Vec<Value> = items(&i["blockedBy"])
        .map(|b| json!({"id": b["identifier"], "title": b["title"], "status": b["status"]["name"]}))
        .collect();
    let deal = &i["client"]["deal"];
    let client = json!({
        "contact": i["client"]["contact"],
        "deal": deal.is_object().then(|| json!({"id": deal["identifier"], "title": deal["title"]})),
    });
    json!({
        "id": i["identifier"],
        "url": reach.url(&i["identifier"]),
        "kind": (i["kind"] != "task").then(|| &i["kind"]),
        "title": i["title"],
        "status": i["status"]["name"],
        "priority": i["priority"],
        "assignee": i["assignee"]["name"],
        "role": i["role"]["name"],
        "labels": names(&i["labels"]),
        "project": i["project"]["name"],
        "parent": i["parent"]["identifier"],
        "client": i["client"].is_object().then_some(client),
        "blockedBy": (!blocked.is_empty()).then_some(blocked),
        "dueDate": i["dueDate"],
    })
}

fn remark(c: &Value) -> Value {
    json!({"id": c["id"], "replyTo": c["parentId"], "author": c["author"]["name"],
        "agent": (c["author"]["kind"] == "app").then_some(true), "createdAt": c["createdAt"], "body": c["body"]})
}

/// An article, a video or a 3D model in a list and after a change.
fn staged(reach: &Reach, x: &Value) -> Value {
    json!({"id": x["identifier"], "url": reach.url(&x["identifier"]), "title": x["title"], "project": x["project"]["name"],
        "stage": x["stage"], "assignee": x["assignee"]["name"]})
}

fn merged(mut one: Value, other: Value) -> Value {
    if let (Value::Object(one), Value::Object(other)) = (&mut one, other) {
        one.extend(other);
    }
    one
}

fn post_brief(reach: &Reach, p: &Value) -> Value {
    let targets: Vec<Value> = items(&p["targets"])
        .map(|t| {
            json!({"id": t["channelId"], "title": t["title"], "state": t["state"], "url": t["url"], "error": t["error"],
                "sentAt": t["sentAt"], "reactions": t["reactions"], "comments": t["comments"]})
        })
        .collect();
    json!({"id": p["identifier"], "url": reach.url(&p["identifier"]), "title": p["title"], "project": p["project"]["name"],
        "stage": p["stage"], "publishAt": p["publishAt"], "channels": targets})
}

fn post_full(reach: &Reach, p: &Value) -> Value {
    let full = merged(
        post_brief(reach, p),
        json!({"selfPublish": p["selfPublish"]}),
    );
    merged(full, p["content"].clone())
}

fn contact_now(k: &Value) -> Value {
    let links: Vec<String> = items(&k["links"])
        .filter_map(|l| {
            Some(format!(
                "{}={}",
                l["channel"].as_str()?,
                l["value"].as_str()?
            ))
        })
        .collect();
    json!({"id": k["id"], "name": k["name"], "organization": k["organization"], "email": k["email"], "links": links,
        "note": k["note"], "conversations": k["conversationCount"], "lastMessageAt": k["lastMessageAt"]})
}

fn conversation_now(c: &Value) -> Value {
    json!({"id": c["id"], "contact": c["contact"], "deal": c["deal"]["identifier"], "channel": c["channel"],
        "subject": c["subject"], "project": c["project"]["name"], "state": c["state"], "sentAt": c["sentAt"],
        "repliedAt": c["repliedAt"], "messages": c["messageCount"], "lastMessage": c["lastMessage"]["text"]})
}

fn message_now(m: &Value) -> Value {
    let from = if m["direction"] == "in" {
        "contact"
    } else {
        "us"
    };
    let files: Vec<Value> = items(&m["files"]).map(file_now).collect();
    json!({"id": m["id"], "from": from, "status": m["status"], "at": m["sentAt"], "recordedBy": m["author"]["name"], "text": m["body"],
        "attachments": (!files.is_empty()).then_some(files)})
}

fn deal_now(reach: &Reach, d: &Value) -> Value {
    let amount = d["amount"]["currency"]
        .as_str()
        .map(|currency| format!("{} {currency}", d["amount"]["value"]));
    merged(
        staged(reach, d),
        json!({"stageAt": d["stageAt"], "leader": d["owner"]["name"], "contact": d["contact"], "amount": amount, "remindAt": d["remindAt"], "createdAt": d["createdAt"]}),
    )
}

/* ---------- The tools ---------- */

pub async fn call(reach: &Reach<'_>, tool: &Tool, given: &Value) -> Result<Vec<Value>, Fail> {
    let args = checked(tool, given)?;
    if tool.name == "open_file" {
        return open_file(reach, &args).await;
    }
    let answer = without_nulls(run(reach, &tool.name, &args).await?);
    Ok(vec![text_of(answer.to_string())])
}

fn text_of(text: String) -> Value {
    let text = match text.char_indices().nth(MAX_TEXT) {
        Some((end, _)) => format!("{}\n… It is longer: the rest is cut off.", &text[..end]),
        None => text,
    };
    json!({"type": "text", "text": text})
}

async fn run(reach: &Reach<'_>, name: &str, args: &Args) -> Result<Value, Fail> {
    match name {
        "get_workspace" => get_workspace(reach).await,
        "search" => search(reach, args).await,
        "fetch" => fetch(reach, args).await,
        "list_issues" => list_issues(reach, args).await,
        "get_issue" => get_issue(reach, args.need("id")).await,
        "create_issue" => create_issue(reach, args).await,
        "update_issue" => update_issue(reach, args).await,
        "delete_issue" => delete(reach, args, "issues").await,
        "add_comment" => add_comment(reach, args).await,
        "edit_comment" => edit_comment(reach, args).await,
        "add_file" => add_file(reach, args).await,
        "prepare_upload" => prepare_upload(reach, args).await,
        "finish_upload" => finish_upload(reach, args.need("id"), args.need("upload")).await,
        "list_articles" => list_staged(reach, args, "articles").await,
        "get_article" => get_article(reach, args.need("id"), args.text("language")).await,
        "create_article" => create_article(reach, args).await,
        "add_article_version" => add_article_version(reach, args).await,
        "set_article_cover" => set_article_cover(reach, args).await,
        "submit_article" => submit_article(reach, args).await,
        "list_videos" => list_staged(reach, args, "videos").await,
        "get_video" => get_video(reach, args.need("id")).await,
        "create_video" => create_video(reach, args).await,
        "list_models" => list_staged(reach, args, "models").await,
        "get_model" => get_model(reach, args.need("id")).await,
        "create_model" => create_model(reach, args).await,
        "get_build" => get_build(reach, args.need("id")).await,
        "get_measurement" => {
            reach
                .get(&format!("/issues/{}/measurement", part(args.need("id"))))
                .await
        }
        "list_telegram_channels" => list_channels(reach).await,
        "get_telegram_members" => get_members(reach, args).await,
        "list_posts" => list_posts(reach, args).await,
        "get_post" => get_post(reach, args.need("id")).await,
        "list_post_comments" => {
            let path = format!("/issues/{}/post/comments", part(args.need("id")));
            Ok(reach.get(&path).await?["comments"].take())
        }
        "create_post" => create_post(reach, args).await,
        "update_post" => update_post(reach, args).await,
        "submit_post" => post_action(reach, args, "submit").await,
        "unpublish_post" => post_action(reach, args, "unpublish").await,
        "return_post" => post_action(reach, args, "return").await,
        "retry_post" => post_action(reach, args, "retry").await,
        "delete_post" => delete_post(reach, args).await,
        "repeat_post" => repeat_post(reach, args).await,
        "list_contacts" => list_contacts(reach, args).await,
        "get_contact" => get_contact(reach, args.need("id")).await,
        "create_contact" => create_contact(reach, args).await,
        "update_contact" => update_contact(reach, args).await,
        "delete_contact" => delete_contact(reach, args).await,
        "list_deals" => list_deals(reach, args).await,
        "get_deal" => get_deal(reach, args.need("id")).await,
        "create_deal" => create_deal(reach, args).await,
        "update_deal" => update_deal(reach, args).await,
        "list_conversations" => list_conversations(reach, args).await,
        "get_conversation" => get_conversation(reach, args.need("id")).await,
        "start_conversation" => start_conversation(reach, args).await,
        "add_message" => add_message(reach, args).await,
        "update_message" => update_message(reach, args).await,
        "delete_message" => delete(reach, args, "messages").await,
        "update_conversation" => update_conversation(reach, args).await,
        "delete_conversation" => delete(reach, args, "conversations").await,
        _ => Err(fail(format!("There is no tool \"{name}\""))),
    }
}

/// For good: the tools say so, and clients ask the owner before a tool that destroys.
async fn delete(reach: &Reach<'_>, args: &Args, kind: &str) -> Result<Value, Fail> {
    let id = args.need("id");
    reach.delete(&format!("/{kind}/{}", part(id)), id).await
}

async fn get_workspace(reach: &Reach<'_>) -> Result<Value, Fail> {
    let (workspace, roles) = tokio::join!(reach.workspace(), reach.get("/roles"));
    let (b, roles) = (workspace?, roles?);
    let project = |id: &Value| {
        items(&b["projects"])
            .find(|p| p["id"] == *id)
            .map(|p| p["name"].clone())
    };
    let list = |name: &str, show: &dyn Fn(&Value) -> Value| -> Value {
        items(&b[name]).map(show).collect()
    };
    let roles: Vec<Value> = items(&roles["roles"])
        .filter(|r| r["enabled"] == true && r["skill"] != "lead")
        .map(|r| json!({"name": r["name"], "project": project(&r["projectId"]), "summary": r["summary"]}))
        .collect();
    Ok(json!({
        "you": reach.name,
        "readOnly": reach.read_only,
        "workspace": b["workspace"]["name"],
        "url": reach.page,
        "key": b["workspace"]["key"],
        "statuses": list("statuses", &|s| json!({"name": s["name"], "type": s["type"]})),
        "projects": list("projects", &|p| json!({"name": p["name"], "state": p["state"], "description": p["description"]})),
        "labels": names(&b["labels"]),
        "members": list("members", &|m| json!({"name": m["name"], "agent": m["kind"] == "app"})),
        "roles": roles,
    }))
}

/// In every kind of item there is: the list of issues has only ordinary ones.
async fn search(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let query = args.need("query").trim().to_lowercase();
    if query.is_empty() {
        return Err(fail("Say what to look for."));
    }
    let issues = with_query(
        "/issues",
        &[
            ("q", Some(query.clone())),
            ("limit", Some("50".into())),
            ("measurements", Some("true".into())),
        ],
    );
    let (issues, articles, videos, models, deals) = tokio::join!(
        reach.get(&issues),
        reach.get("/articles"),
        reach.get("/videos"),
        reach.get("/models"),
        reach.get("/deals"),
    );
    let mut found = Vec::new();
    for (kind, list, name) in [
        ("issue", issues, "issues"),
        ("article", articles, "articles"),
        ("video", videos, "videos"),
        ("3D model", models, "models"),
        ("deal", deals, "deals"),
    ] {
        let list = list?;
        let fits = |item: &&Value| {
            kind == "issue"
                || same(item["identifier"].as_str(), &query)
                || item["title"]
                    .as_str()
                    .is_some_and(|title| title.to_lowercase().contains(&query))
        };
        found.extend(items(&list[name]).filter(fits).take(50).map(|item| {
            json!({"id": item["identifier"], "title": item["title"], "url": reach.url(&item["identifier"]),
                "kind": kind, "project": item["project"]["name"]})
        }));
    }
    Ok(json!({ "results": found }))
}

async fn fetch(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let id = args.need("id");
    let mut issue = reach.get(&format!("/issues/{}", part(id))).await?["issue"].take();
    let full = match issue["kind"].as_str().unwrap_or_default() {
        "article" => get_article(reach, id, None).await,
        "video" => get_video(reach, id).await,
        "animation" | "set" | "reference" | "asset" | "model" => get_model(reach, id).await,
        "deal" => get_deal(reach, id).await,
        _ => get_issue(reach, id).await,
    }?;
    let text = serde_json::to_string_pretty(&without_nulls(full)).unwrap_or_default();
    // Room for the marks around it.
    let text: String = text.chars().take(MAX_TEXT - 10_000).collect();
    let url = reach.url(&issue["identifier"]);
    Ok(json!({
        "id": issue["identifier"].take(), "title": issue["title"].take(), "text": text, "url": url,
        "metadata": {"kind": issue["kind"].take(), "project": issue["project"]["name"].take()},
    }))
}

/* ---------- Issues ---------- */

async fn list_issues(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let assignee = match args.text("assignee") {
        Some("none") => Some("none".into()),
        Some(name) => by_name(&reach.workspace().await?["members"], name, "member")?
            .as_str()
            .map(str::to_owned),
        None => None,
    };
    let deal = deal_of(reach, args).await?;
    let given = |name: &str| args.text(name).map(str::to_owned);
    let number = |name: &str| args.value(name).map(|value| value.to_string());
    let path = with_query(
        "/issues",
        &[
            ("project", given("project")),
            ("status", given("status")),
            ("assignee", assignee),
            ("label", given("label")),
            ("contact", given("contact")),
            (
                "deal",
                deal.and_then(|deal| deal["id"].as_str().map(str::to_owned)),
            ),
            ("q", given("query")),
            ("limit", number("limit").or(Some("50".into()))),
            ("offset", number("offset")),
            ("measurements", Some("true".into())),
        ],
    );
    let issues = reach.get(&path).await?;
    Ok(items(&issues["issues"]).map(|i| brief(reach, i)).collect())
}

async fn get_issue(reach: &Reach<'_>, id: &str) -> Result<Value, Fail> {
    let path = format!("/issues/{}", part(id));
    let (issue, comments, files) =
        tokio::join!(reach.get(&path), reach.comments(id), reach.files(id));
    let found = issue?;
    let issue = &found["issue"];
    let rules = issue["project"]["rules"].as_str().unwrap_or_default();
    let children: Vec<Value> = items(&found["children"])
        .map(|c| json!({"id": c["identifier"], "title": c["title"], "status": c["status"]["name"]}))
        .collect();
    let rest = json!({
        "projectRules": (!rules.is_empty()).then_some(rules),
        "creator": issue["creator"]["name"],
        "createdAt": issue["createdAt"],
        "description": issue["description"],
        "subIssues": children,
        "comments": comments?,
        "attachments": files?,
    });
    Ok(merged(brief(reach, issue), rest))
}

/// Names to the ids the API takes; "none" clears a field.
async fn changes(reach: &Reach<'_>, args: &Args) -> Result<Map<String, Value>, Fail> {
    let workspace = if ["status", "assignee", "project"]
        .iter()
        .any(|name| args.0.contains_key(*name))
    {
        reach.workspace().await?
    } else {
        Value::Null
    };
    let id = |arg: &str, list: &str, what: &str| -> Result<Option<Value>, Fail> {
        match args.text(arg) {
            Some("none") if arg == "assignee" => Ok(Some(Value::Null)),
            Some(name) => by_name(&workspace[list], name, what).map(Some),
            None => Ok(None),
        }
    };
    Ok(fields([
        ("title", args.value("title")),
        ("description", args.value("text")),
        ("statusId", id("status", "statuses", "status")?),
        ("assigneeId", id("assignee", "members", "member")?),
        ("projectId", id("project", "projects", "project")?),
        ("priority", args.value("priority")),
        ("role", args.or_none("role")),
        ("parentId", args.or_none("parent")),
        ("contactId", args.or_none("contact")),
        ("dealId", args.or_none("deal")),
        ("blockedByIds", args.value("blocked_by")),
        ("dueDate", args.or_none("due")),
    ]))
}

async fn save_labels(reach: &Reach<'_>, args: &Args, id: &str) -> Result<Value, Fail> {
    let path = format!("/issues/{}", part(id));
    for name in args.list("add_label").unwrap_or_default() {
        reach
            .post(&format!("{path}/labels"), json!({ "name": name }))
            .await?;
    }
    let mut now = reach.get(&path).await?["issue"].take();
    let gone = args.list("remove_label").unwrap_or_default();
    if !gone.is_empty() {
        let off = |label: &&Value| gone.iter().any(|name| same(label["name"].as_str(), name));
        for label in items(&now["labels"]).filter(off) {
            let label = label["id"].as_str().unwrap_or_default();
            reach
                .ask(Method::DELETE, &format!("{path}/labels/{label}"), None)
                .await?;
        }
        now = reach.get(&path).await?["issue"].take();
    }
    Ok(brief(reach, &now))
}

async fn create_issue(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let fields = changes(reach, args).await?;
    let made = reach.post("/issues", fields).await?;
    let id = made["issue"]["identifier"].as_str().unwrap_or_default();
    save_labels(reach, args, id)
        .await
        .map_err(|Fail(why)| fail(format!("{id} is created, but without its labels: {why}")))
}

async fn update_issue(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    if args.0.len() < 2 {
        return Err(fail(NOTHING));
    }
    let id = args.need("id");
    let fields = changes(reach, args).await?;
    if !fields.is_empty() {
        reach
            .patch(&format!("/issues/{}", part(id)), fields)
            .await?;
    }
    save_labels(reach, args, id).await
}

async fn add_comment(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/issues/{}/comments", part(args.need("id")));
    let body = json!({"body": args.need("text"), "parentId": args.text("reply_to")});
    Ok(remark(&reach.post(&path, body).await?["comment"]))
}

async fn edit_comment(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/comments/{}", part(args.need("id")));
    let body = json!({"body": args.need("text")});
    Ok(remark(&reach.patch(&path, body).await?["comment"]))
}

/* ---------- Files ---------- */

fn extension(name: &str) -> String {
    name.rsplit_once('.')
        .map_or("", |(_, extension)| extension)
        .to_lowercase()
}

const TEXTS: &[&str] = &[
    "txt", "md", "csv", "tsv", "json", "jsonl", "yaml", "yml", "toml", "xml", "html", "css", "js",
    "ts", "py", "rs", "log", "srt", "vtt", "ini", "sql", "sh", "svg",
];

/// The id alone, also when it is written like in a text.
fn attachment_id(given: &str) -> &str {
    let given = given.trim();
    given.strip_prefix("attachment:").unwrap_or(given)
}

async fn open_file(reach: &Reach<'_>, args: &Args) -> Result<Vec<Value>, Fail> {
    let id = args.need("id");
    // Issues are shown by their numbers, only a conversation by its id.
    let files: Vec<Value> = if Uuid::parse_str(id.trim()).is_ok() {
        let found = reach.get(&format!("/conversations/{}", part(id))).await?;
        items(&found["messages"])
            .flat_map(|message| items(&message["files"]))
            .cloned()
            .collect()
    } else {
        let found = reach
            .get(&format!("/issues/{}/attachments", part(id)))
            .await?;
        items(&found["attachments"]).cloned().collect()
    };
    let asked = attachment_id(args.need("attachment"));
    let file = files
        .iter()
        .find(|file| same(file["id"].as_str(), asked))
        .ok_or(fail("There is no such file there."))?;
    let link = file["downloadUrl"].as_str().ok_or(fail(
        "The site has no storage of files, so it cannot be opened.",
    ))?;
    let name = file["fileName"].as_str().unwrap_or_default();
    let kind = file["contentType"].as_str().unwrap_or_default();
    let size = file["size"].as_u64().unwrap_or(u64::MAX) as usize;
    let picture = ["image/png", "image/jpeg", "image/gif", "image/webp"].contains(&kind);
    let words = TEXTS.contains(&extension(name).as_str());
    let about =
        json!({"file": name, "type": kind, "size": size, "download": link, "for": "about an hour"});
    if !(picture && size <= MAX_PICTURE || words && size <= MAX_FETCHED) {
        return Ok(vec![text_of(about.to_string())]);
    }
    let bytes = reach
        .app
        .http
        .get(link)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|_| fail("The storage does not answer. Try again later."))?
        .bytes()
        .await
        .map_err(|_| fail("The storage does not answer. Try again later."))?;
    Ok(vec![if picture {
        json!({"type": "image", "data": STANDARD.encode(&bytes), "mimeType": kind})
    } else {
        text_of(String::from_utf8_lossy(&bytes).into_owned())
    }])
}

/// The file of a public address, and its type.
async fn fetched(address: &str) -> Result<(Vec<u8>, String), Fail> {
    let mut address = address.to_owned();
    // Each step is checked like the first one: a redirect must not lead inside either.
    for _ in 0..4 {
        let (http, url) = outside::client(&address, Duration::from_secs(40), &[])
            .await
            // Only blogs may be inside: the advice about TRUSTED_HOSTS would not help here.
            .map_err(|error| match error {
                outside::INSIDE => fail(outside::NOT_PUBLIC),
                error => fail(error),
            })?;
        let mut answer = http
            .get(url.clone())
            .send()
            .await
            .map_err(|_| fail(outside::SILENT))?;
        if answer.status().is_redirection() {
            address = answer
                .headers()
                .get("location")
                .and_then(|to| to.to_str().ok())
                .and_then(|to| url.join(to).ok())
                .ok_or(fail(outside::SILENT))?
                .into();
            continue;
        }
        if answer.status() != StatusCode::OK {
            return Err(fail(format!(
                "The address answered {}.",
                answer.status().as_u16()
            )));
        }
        let kind = answer
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|kind| kind.to_str().ok())
            .and_then(|kind| kind.split(';').next())
            .unwrap_or_default()
            .trim()
            .to_lowercase();
        let mut bytes = Vec::new();
        while let Some(chunk) = answer.chunk().await.map_err(|_| fail(outside::SILENT))? {
            bytes.extend_from_slice(&chunk);
            if bytes.len() > MAX_FETCHED {
                return Err(fail("The file is larger than 25 MB."));
            }
        }
        return Ok((bytes, kind));
    }
    Err(fail("The address leads from one place to another."))
}

/// A picture is shown only by the extension of its name.
fn file_name(name: &str, kind: &str) -> String {
    let name = name.trim();
    let name = if name.is_empty() { "file" } else { name };
    let ending = match kind {
        "image/png" => ".png",
        "image/jpeg" => ".jpg",
        "image/gif" => ".gif",
        "image/webp" => ".webp",
        "video/mp4" => ".mp4",
        "application/pdf" => ".pdf",
        _ => "",
    };
    if extension(name).is_empty() {
        format!("{name}{ending}")
    } else {
        name.to_owned()
    }
}

async fn add_file(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let named = args.text("file_name");
    let file = args.value("file");
    let from = file.as_ref().map(|file| &file["download_url"]);
    let from = from.and_then(Value::as_str).or(args.text("url"));
    let (bytes, name) = match (args.text("text"), from) {
        (Some(text), None) => {
            let name = named.ok_or(fail("\"file_name\" is missing."))?;
            (text.as_bytes().to_vec(), name.to_owned())
        }
        (None, Some(address)) if file.is_none() || args.text("url").is_none() => {
            let (bytes, kind) = fetched(address).await?;
            let last = Url::parse(address)
                .ok()
                .and_then(|url| url.path_segments()?.next_back().map(str::to_owned));
            let given = file.as_ref().and_then(|file| file["file_name"].as_str());
            let name = named.or(given).or(last.as_deref()).unwrap_or_default();
            (bytes, file_name(name, &kind))
        }
        _ => return Err(fail("Give one of: file, url or text.")),
    };
    let id = args.need("id");
    let path = format!("/issues/{}/attachments", part(id));
    let opened = reach
        .post(&path, json!({"fileName": name, "size": bytes.len()}))
        .await?;
    let upload = &opened["upload"];
    let size = upload["partSize"].as_u64().unwrap_or(1).max(1) as usize;
    for (link, chunk) in items(&upload["parts"]).zip(bytes.chunks(size)) {
        reach
            .app
            .http
            .put(link.as_str().unwrap_or_default())
            .timeout(Duration::from_secs(40))
            .body(chunk.to_vec())
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|_| fail("The storage does not answer. Try again later."))?;
    }
    finish_upload(reach, id, upload["id"].as_str().unwrap_or_default()).await
}

async fn prepare_upload(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/issues/{}/attachments", part(args.need("id")));
    let body = json!({"fileName": args.need("file_name"), "size": args.value("size")});
    let opened = reach.post(&path, body).await?;
    let upload = &opened["upload"];
    Ok(json!({"upload": upload["id"], "partSize": upload["partSize"], "parts": upload["parts"]}))
}

async fn finish_upload(reach: &Reach<'_>, id: &str, upload: &str) -> Result<Value, Fail> {
    let path = format!("/issues/{}/attachments/{}/complete", part(id), part(upload));
    let done = reach.ask(Method::POST, &path, None).await?;
    let file = &done["attachment"];
    Ok(
        json!({"attachment": file["id"], "file": file["fileName"], "type": file["contentType"], "size": file["size"], "markdown": file["markdown"]}),
    )
}

/* ---------- Articles, videos, 3D models, builds ---------- */

async fn list_staged(reach: &Reach<'_>, args: &Args, kind: &str) -> Result<Value, Fail> {
    let path = with_query(
        &format!("/{kind}"),
        &[("project", args.text("project").map(str::to_owned))],
    );
    let found = reach.get(&path).await?;
    Ok(items(&found[kind]).map(|x| staged(reach, x)).collect())
}

fn article_version(v: &Value) -> Value {
    json!({"title": v["title"], "slug": v["slug"], "description": v["description"], "tags": v["tags"],
        "by": v["author"]["name"], "createdAt": v["createdAt"], "text": v["body"]})
}

async fn get_article(reach: &Reach<'_>, id: &str, language: Option<&str>) -> Result<Value, Fail> {
    let path = format!("/articles/{}", part(id));
    let (article, comments, files) =
        tokio::join!(reach.get(&path), reach.comments(id), reach.files(id));
    let found = article?;
    let a = &found["article"];
    let newest = |kind: &str, language: &Value| {
        items(&a["versions"])
            .find(|v| v["kind"] == kind && v["language"] == *language)
            .map(article_version)
    };
    let language = language.map_or_else(|| a["language"].clone(), Value::from);
    let facts: Vec<Value> = items(&a["facts"])
        .map(|f| json!({"fact": f["number"], "source": f["source"], "claim": f["claim"], "quote": f["quote"], "state": f["state"], "note": f["note"]}))
        .collect();
    let sources: Vec<Value> = items(&a["sources"])
        .map(|s| json!({"source": s["number"], "title": s["title"], "url": s["url"], "published": s["published"]}))
        .collect();
    // What the owner has told only to understand the matter does not go to an assistant that reads the web.
    let knowledge: Vec<Value> = items(&a["knowledge"])
        .filter(|k| k["use"] != "context")
        .map(|k| {
            let body = k["body"].as_str().filter(|body| !body.is_empty());
            json!({"use": k["use"], "kind": k["kind"], "title": k["title"], "text": body, "download": k["downloadUrl"]})
        })
        .collect();
    let rest = json!({
        "topic": a["description"],
        "language": a["language"],
        "languages": a["languages"],
        "minutes": a["minutes"],
        "words": a["words"],
        "minSources": a["minSources"],
        "showSources": a["showSources"],
        "pictures": a["pictures"],
        "publishAt": a["publishAt"],
        "cover": a["coverId"],
        "coverAlt": a["coverAlt"],
        "published": a["urls"],
        "plan": newest("plan", &a["language"]),
        "text": newest("text", &language),
        "sources": sources,
        "facts": facts,
        "knowledge": knowledge,
        "attachments": files?,
        "comments": comments?,
    });
    Ok(merged(staged(reach, a), rest))
}

async fn create_article(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let mut body = fields([
        ("projectId", Some(reach.place(args).await?)),
        ("topic", args.value("topic")),
        ("minutes", args.value("minutes").or(Some(json!(5)))),
        ("language", args.value("language")),
        ("languages", args.value("translation")),
        ("showSources", args.value("show_sources")),
        ("pictures", args.value("picture")),
        ("publishAt", args.moment("publish_at")?),
    ]);
    body.insert("reviewPlan".into(), args.flag("review_plan").into());
    body.insert("start".into(), args.flag("start").into());
    let made = reach.post("/articles", body).await?;
    let words = json!({"words": made["article"]["words"]});
    Ok(merged(staged(reach, &made["article"]), words))
}

async fn add_article_version(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/articles/{}/versions", part(args.need("id")));
    let body = fields([
        ("title", args.value("title")),
        ("slug", args.value("slug")),
        ("description", args.value("description")),
        ("tags", args.value("tag")),
        ("body", args.value("text")),
    ]);
    Ok(staged(reach, &reach.post(&path, body).await?["article"]))
}

async fn set_article_cover(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/articles/{}/cover", part(args.need("id")));
    let body = json!({"attachmentId": args.need("attachment"), "alt": args.need("alt")});
    let done = reach.ask(Method::PUT, &path, Some(body)).await?;
    Ok(staged(reach, &done["article"]))
}

async fn submit_article(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/articles/{}/submit", part(args.need("id")));
    let done = reach.ask(Method::POST, &path, None).await?;
    Ok(staged(reach, &done["article"]))
}

async fn get_video(reach: &Reach<'_>, id: &str) -> Result<Value, Fail> {
    let path = format!("/videos/{}", part(id));
    let (video, comments) = tokio::join!(reach.get(&path), reach.comments(id));
    let found = video?;
    let v = &found["video"];
    let posts: Vec<Value> = items(&v["posts"])
        .map(|p| json!({"platform": p["platform"], "language": p["language"], "title": p["title"], "text": p["text"], "url": p["url"]}))
        .collect();
    let versions: Vec<Value> = items(&v["versions"])
        .map(|x| json!({"number": x["number"], "language": x["language"], "file": x["fileName"], "by": x["author"]["name"], "createdAt": x["createdAt"], "download": x["downloadUrl"]}))
        .collect();
    let rest = json!({
        "format": v["format"],
        "publishAt": v["publishAt"],
        "idea": v["idea"],
        "brief": v["brief"],
        "language": v["language"],
        "languages": v["languages"],
        "posts": posts,
        "versions": versions,
        "comments": comments?,
    });
    Ok(merged(staged(reach, v), rest))
}

async fn create_video(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let body = fields([
        ("projectId", Some(reach.place(args).await?)),
        ("title", args.value("title")),
        ("idea", args.value("text")),
        ("format", args.value("format")),
        ("publishAt", args.moment("publish_at")?),
    ]);
    Ok(staged(reach, &reach.post("/videos", body).await?["video"]))
}

async fn get_model(reach: &Reach<'_>, id: &str) -> Result<Value, Fail> {
    let path = format!("/models/{}", part(id));
    let (model, comments, files) =
        tokio::join!(reach.get(&path), reach.comments(id), reach.files(id));
    let found = model?;
    let m = &found["model"];
    // Newest first, and of every stage only the newest matters.
    let mut versions: Vec<Value> = Vec::new();
    for v in items(&m["versions"]) {
        if !versions.iter().any(|known| known["stage"] == v["stage"]) {
            versions.push(json!({"stage": v["stage"], "number": v["number"], "createdAt": v["createdAt"], "text": v["body"]}));
        }
    }
    let assets: Vec<Value> = items(&m["assets"])
        .map(|a| json!({"id": a["identifier"], "title": a["title"], "stage": a["stage"]}))
        .collect();
    let rest = json!({
        "animation": m["isAnimation"],
        "set": m["isSet"],
        "reference": m["isReference"],
        "ofSet": m["setIdentifier"],
        "variantOf": m["variantOf"],
        "description": m["description"],
        "newestVersions": versions,
        "assets": (m["isSet"] == true).then_some(assets),
        "attachments": files?,
        "comments": comments?,
    });
    Ok(merged(staged(reach, m), rest))
}

async fn create_model(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let body = fields([
        ("projectId", Some(reach.place(args).await?)),
        ("title", args.value("title")),
        ("description", args.value("text")),
        ("isAnimation", args.value("animation")),
        ("isSet", args.value("set")),
    ]);
    Ok(staged(reach, &reach.post("/models", body).await?["model"]))
}

async fn get_build(reach: &Reach<'_>, id: &str) -> Result<Value, Fail> {
    let path = format!("/builds/{}", part(id));
    let (build, comments, files, workspace) = tokio::join!(
        reach.get(&path),
        reach.comments(id),
        reach.files(id),
        reach.workspace(),
    );
    let (mut build, workspace) = (build?["build"].take(), workspace?);
    // Agents by their names, not ids.
    for list in ["workers", "taskWorkers"] {
        let named: Option<Vec<Value>> = build[list].as_array().map(|ids| {
            let name = |id: &Value| {
                items(&workspace["members"])
                    .find(|m| m["id"] == *id)
                    .map_or(Value::Null, |m| m["name"].clone())
            };
            ids.iter().map(name).collect()
        });
        if let Some(named) = named {
            build[list] = named.into();
        }
    }
    let rest =
        json!({"url": reach.url(&json!(id.trim())), "attachments": files?, "comments": comments?});
    Ok(merged(build, rest))
}

/* ---------- Telegram ---------- */

async fn list_channels(reach: &Reach<'_>) -> Result<Value, Fail> {
    let (telegram, workspace) = tokio::join!(reach.get("/telegram"), reach.workspace());
    let (telegram, workspace) = (telegram?, workspace?);
    let project = |id: &Value| {
        items(&workspace["projects"])
            .find(|p| p["id"] == *id)
            .map(|p| p["name"].clone())
    };
    let channels: Vec<Value> = items(&telegram["channels"])
        .map(|c| {
            let username = c["username"].as_str().map(|name| format!("@{name}"));
            json!({"id": c["id"], "title": c["title"], "username": username, "kind": c["kind"], "state": c["state"],
                "canPost": c["rights"]["post"], "project": project(&c["projectId"]), "members": c["members"],
                "comments": c["discussion"], "error": c["error"]})
        })
        .collect();
    let by_themselves: Vec<Value> = items(&telegram["autopublish"])
        .filter_map(project)
        .collect();
    Ok(
        json!({"configured": telegram["configured"], "channels": channels, "autopublish": by_themselves}),
    )
}

async fn get_members(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let ids = reach.channels(args, "channel").await?.unwrap_or_default();
    let id = ids.first().and_then(Value::as_str).unwrap_or_default();
    let path = with_query(
        &format!("/telegram/channels/{id}/members"),
        &[("days", args.value("days").map(|days| days.to_string()))],
    );
    Ok(reach.get(&path).await?["days"].take())
}

async fn list_posts(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let time = |name: &str| -> Result<Option<String>, Fail> {
        let at = args.moment(name)?;
        Ok(at.and_then(|at| at.as_str().map(str::to_owned)))
    };
    let path = with_query(
        "/posts",
        &[
            ("projectId", args.text("project").map(str::to_owned)),
            ("stage", args.text("stage").map(str::to_owned)),
            ("from", time("since")?),
            ("to", time("until")?),
        ],
    );
    let posts = reach.get(&path).await?;
    let show = if args.flag("full") {
        post_full
    } else {
        post_brief
    };
    Ok(items(&posts["posts"]).map(|p| show(reach, p)).collect())
}

async fn get_post(reach: &Reach<'_>, id: &str) -> Result<Value, Fail> {
    let post = reach.get(&format!("/issues/{}/post", part(id))).await?;
    Ok(post_full(reach, &post))
}

/// The given fields as the API has them.
async fn post_input(reach: &Reach<'_>, args: &Args) -> Result<Map<String, Value>, Fail> {
    let media = args.value("media").map(|media| -> Value {
        items(&media)
            .map(|m| json!({"attachmentId": m["attachment"], "kind": m["kind"], "spoiler": m["spoiler"] == true}))
            .collect()
    });
    let buttons = args.json("buttons")?.map(|buttons| {
        if buttons.is_null() {
            json!([])
        } else {
            buttons
        }
    });
    let content = fields([
        ("text", args.value("post_text")),
        ("media", media),
        ("poll", args.json("poll")?),
        ("buttons", buttons),
        ("silent", args.value("silent")),
        ("protect", args.value("protect")),
        ("pin", args.value("pin")),
        ("captionAbove", args.value("caption_above")),
        ("linkPreview", args.value("link_preview")),
    ]);
    Ok(fields([
        ("content", (!content.is_empty()).then(|| content.into())),
        (
            "channelIds",
            reach.channels(args, "channels").await?.map(Value::from),
        ),
        ("publishAt", args.moment("goes_out")?),
    ]))
}

async fn create_post(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let mut body = post_input(reach, args).await?;
    body.entry("content").or_insert_with(|| json!({}));
    body.extend(fields([
        ("title", args.value("title")),
        ("projectId", reach.project(args).await?),
    ]));
    Ok(post_full(reach, &reach.post("/posts", body).await?["post"]))
}

async fn update_post(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/issues/{}/post", part(args.need("id")));
    let body = something(post_input(reach, args).await?)?;
    Ok(post_full(
        reach,
        &reach.ask(Method::PUT, &path, Some(body)).await?,
    ))
}

async fn post_action(reach: &Reach<'_>, args: &Args, action: &str) -> Result<Value, Fail> {
    let path = format!("/issues/{}/post/{action}", part(args.need("id")));
    Ok(post_full(
        reach,
        &reach.ask(Method::POST, &path, None).await?,
    ))
}

async fn delete_post(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let id = args.need("id");
    reach
        .delete(&format!("/issues/{}/post", part(id)), id)
        .await
}

async fn repeat_post(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/issues/{}/post/repeat", part(args.need("id")));
    let body = fields([
        ("title", args.value("title")),
        ("projectId", reach.project(args).await?),
        (
            "channelIds",
            reach.channels(args, "channels").await?.map(Value::from),
        ),
        ("publishAt", args.moment("goes_out")?),
    ]);
    Ok(post_full(reach, &reach.post(&path, body).await?["post"]))
}

/* ---------- Contacts, deals, conversations ---------- */

async fn list_contacts(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = with_query(
        "/contacts",
        &[
            ("q", Some(args.need("query").to_owned())),
            ("offset", args.value("offset").map(|n| n.to_string())),
            ("project", args.text("project").map(str::to_owned)),
        ],
    );
    let found = reach.get(&path).await?;
    let contacts: Vec<Value> = items(&found["contacts"]).map(contact_now).collect();
    Ok(json!({"total": found["total"], "contacts": contacts}))
}

async fn get_contact(reach: &Reach<'_>, id: &str) -> Result<Value, Fail> {
    let path = format!("/contacts/{}", part(id));
    let talks = with_query("/conversations", &[("contact", Some(id.trim().to_owned()))]);
    let (contact, talks) = tokio::join!(reach.get(&path), reach.get(&talks));
    let talks: Vec<Value> = items(&talks?["conversations"])
        .map(conversation_now)
        .collect();
    Ok(merged(
        contact_now(&contact?["contact"]),
        json!({ "conversations": talks }),
    ))
}

fn links(args: &Args, name: &str) -> Result<Vec<Value>, Fail> {
    let read = |given: &str| {
        given
            .split_once('=')
            .map(|(channel, value)| json!({"channel": channel.trim(), "value": value.trim()}))
            .ok_or_else(|| fail(format!("\"{given}\" is not CHANNEL=NAME_OR_URL.")))
    };
    let given = args.list(name).unwrap_or_default();
    given.into_iter().map(read).collect()
}

fn contact_fields(args: &Args) -> Map<String, Value> {
    fields([
        ("name", args.value("name")),
        ("organization", args.value("organization")),
        ("email", args.or_none("email")),
        ("note", args.value("note")),
    ])
}

async fn create_contact(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let mut body = contact_fields(args);
    body.insert("links".into(), links(args, "add_link")?.into());
    body.extend(fields([("projectId", reach.project(args).await?)]));
    Ok(contact_now(
        &reach.post("/contacts", body).await?["contact"],
    ))
}

async fn update_contact(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/contacts/{}", part(args.need("id")));
    let mut body = contact_fields(args);
    let (new, gone) = (links(args, "add_link")?, links(args, "remove_link")?);
    if !new.is_empty() || !gone.is_empty() {
        let now = reach.get(&path).await?;
        let kept = items(&now["contact"]["links"])
            .filter(|link| {
                !gone
                    .iter()
                    .any(|g| g["channel"] == link["channel"] && g["value"] == link["value"])
            })
            .cloned();
        body.insert("links".into(), kept.chain(new).collect());
    }
    let done = reach.patch(&path, something(body)?).await?;
    Ok(contact_now(&done["contact"]))
}

async fn delete_contact(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let project = match &reach.who {
        Who::Assistant(_) => Some(reach.place(args).await?),
        Who::Key(_) => reach.project(args).await?,
    };
    match project.as_ref().and_then(Value::as_str) {
        Some(project) => {
            let id = args.need("id");
            let path = format!("/projects/{project}/contacts/{}", part(id));
            reach.delete(&path, id).await
        }
        None => delete(reach, args, "contacts").await,
    }
}

async fn list_deals(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = with_query(
        "/deals",
        &[
            ("project", args.text("project").map(str::to_owned)),
            ("stage", args.text("stage").map(str::to_owned)),
        ],
    );
    let found = reach.get(&path).await?;
    Ok(items(&found["deals"]).map(|d| deal_now(reach, d)).collect())
}

async fn get_deal(reach: &Reach<'_>, id: &str) -> Result<Value, Fail> {
    let path = format!("/deals/{}", part(id));
    let (deal, comments, files) =
        tokio::join!(reach.get(&path), reach.comments(id), reach.files(id));
    let found = deal?;
    let d = &found["deal"];
    let (contact, others) = match d["contact"]["id"].as_str() {
        Some(contact) => {
            let others = reach.get(&format!("/deals?contact={contact}")).await?;
            let others: Vec<Value> = items(&others["deals"])
                .filter(|other| other["id"] != d["id"])
                .map(|other| deal_now(reach, other))
                .collect();
            (get_contact(reach, contact).await?, others)
        }
        None => (Value::Null, Vec::new()),
    };
    let rest = json!({
        "request": d["request"],
        "description": d["description"],
        "contact": contact,
        "contactDeals": others,
        "attachments": files?,
        "comments": comments?,
    });
    Ok(merged(deal_now(reach, d), rest))
}

fn amount(args: &Args) -> Result<Option<Value>, Fail> {
    let Some(Value::String(given)) = args.or_none("amount") else {
        return Ok(args.or_none("amount"));
    };
    let read = given.trim().split_once(' ').and_then(|(value, currency)| {
        let value: f64 = value.parse().ok().filter(|value: &f64| value.is_finite())?;
        Some(json!({"value": value, "currency": currency.trim().to_uppercase()}))
    });
    read.map(Some).ok_or(fail(
        "\"amount\" is a number with a currency code, like \"1500 USD\", or none.",
    ))
}

/// A day means its morning.
fn reminder(args: &Args) -> Result<Option<Value>, Fail> {
    let day = args
        .text("remind")
        .and_then(|day| NaiveDate::parse_from_str(day.trim(), "%Y-%m-%d").ok())
        .and_then(|day| day.and_hms_opt(9, 0, 0));
    match day {
        Some(at) => Ok(Some(
            DateTime::<Utc>::from_naive_utc_and_offset(at, Utc)
                .to_rfc3339_opts(SecondsFormat::Secs, true)
                .into(),
        )),
        None => args
            .moment("remind")
            .map_err(|_| fail("\"remind\" is a day, YYYY-MM-DD, a time with its zone, or none.")),
    }
}

async fn create_deal(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let body = fields([
        ("projectId", Some(reach.place(args).await?)),
        ("title", args.value("title")),
        ("description", args.value("text")),
        ("contactId", args.or_none("contact")),
        ("amount", amount(args)?),
    ]);
    Ok(deal_now(reach, &reach.post("/deals", body).await?["deal"]))
}

async fn update_deal(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let leader = match args.or_none("leader") {
        Some(Value::String(name)) => Some(by_name(
            &reach.workspace().await?["members"],
            &name,
            "member",
        )?),
        other => other,
    };
    let path = format!("/deals/{}", part(args.need("id")));
    let body = something(fields([
        ("title", args.value("title")),
        ("description", args.value("text")),
        ("contactId", args.or_none("contact")),
        ("amount", amount(args)?),
        ("remindAt", reminder(args)?),
        ("stage", args.value("stage")),
        ("ownerId", leader),
    ]))?;
    Ok(deal_now(reach, &reach.patch(&path, body).await?["deal"]))
}

/// The id of the deal of an argument, with its contact.
async fn deal_of(reach: &Reach<'_>, args: &Args) -> Result<Option<Value>, Fail> {
    match args.text("deal") {
        Some(id) => Ok(Some(
            reach.get(&format!("/deals/{}", part(id))).await?["deal"].take(),
        )),
        None => Ok(None),
    }
}

async fn list_conversations(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let deal = deal_of(reach, args).await?;
    let given = |name: &str| args.text(name).map(str::to_owned);
    let path = with_query(
        "/conversations",
        &[
            ("project", given("project")),
            ("contact", given("contact")),
            (
                "deal",
                deal.and_then(|deal| deal["id"].as_str().map(str::to_owned)),
            ),
            ("channel", given("channel")),
            ("state", given("state")),
            ("q", given("query")),
            ("offset", args.value("offset").map(|n| n.to_string())),
        ],
    );
    let found = reach.get(&path).await?;
    let talks: Vec<Value> = items(&found["conversations"])
        .map(conversation_now)
        .collect();
    Ok(json!({"total": found["total"], "conversations": talks}))
}

async fn get_conversation(reach: &Reach<'_>, id: &str) -> Result<Value, Fail> {
    let found = reach.get(&format!("/conversations/{}", part(id))).await?;
    let messages: Vec<Value> = items(&found["messages"]).map(message_now).collect();
    Ok(merged(
        conversation_now(&found["conversation"]),
        json!({ "messages": messages }),
    ))
}

fn message_fields(args: &Args) -> Result<Map<String, Value>, Fail> {
    let direction = if args.text("from") == Some("contact") {
        "in"
    } else {
        "out"
    };
    Ok(fields([
        ("direction", Some(direction.into())),
        ("status", args.value("message_status")),
        ("sentAt", args.moment("at")?),
        ("body", args.value("message")),
        ("files", message_files(args)),
    ]))
}

/// The files of a message by their ids: the site copies the ones of issues.
fn message_files(args: &Args) -> Option<Value> {
    let ids = args.list("attachments")?;
    Some(ids.into_iter().map(attachment_id).collect())
}

async fn start_conversation(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let message = message_fields(args)?;
    let deal = deal_of(reach, args).await?;
    let of_deal = deal.as_ref().map(|deal| deal["contact"]["id"].clone());
    let contact = args
        .value("contact")
        .or(of_deal)
        .ok_or(fail("Say with whom it is: give the contact or the deal."))?;
    if contact.is_null() {
        return Err(fail(
            "The deal has no contact yet: give it one with update_deal.",
        ));
    }
    let body = fields([
        ("contactId", Some(contact)),
        ("dealId", deal.map(|deal| deal["id"].clone())),
        ("channel", args.value("channel")),
        ("subject", args.value("subject")),
        ("projectId", reach.project(args).await?),
        ("message", Some(message.into())),
    ]);
    Ok(conversation_now(
        &reach.post("/conversations", body).await?["conversation"],
    ))
}

async fn add_message(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/conversations/{}/messages", part(args.need("id")));
    let done = reach.post(&path, message_fields(args)?).await?;
    Ok(message_now(&done["message"]))
}

async fn update_message(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/messages/{}", part(args.need("id")));
    let body = something(fields([
        ("status", args.value("message_status")),
        ("sentAt", args.moment("at")?),
        ("body", args.value("message")),
        ("files", message_files(args)),
    ]))?;
    Ok(message_now(&reach.patch(&path, body).await?["message"]))
}

async fn update_conversation(reach: &Reach<'_>, args: &Args) -> Result<Value, Fail> {
    let path = format!("/conversations/{}", part(args.need("id")));
    let body = something(fields([
        ("result", args.or_none("result")),
        ("subject", args.value("subject")),
        ("projectId", reach.project(args).await?),
    ]))?;
    Ok(conversation_now(
        &reach.patch(&path, body).await?["conversation"],
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_tool_is_described_and_carried_out() {
        let code = include_str!("connector_tools.rs");
        for tool in TOOLS.iter() {
            let name = &tool.name;
            assert!(
                code.contains(&format!("\"{name}\" => ")) || name == "open_file",
                "{name}"
            );
            assert!(name.len() <= 64, "{name}");
            for (arg, schema) in tool.schema["properties"].as_object().unwrap() {
                assert!(schema["type"].is_string(), "{name} {arg}");
                assert!(
                    schema["description"].as_str().is_some_and(|d| d.len() > 4),
                    "{name} {arg}"
                );
            }
            for arg in items(&tool.schema["required"]) {
                let arg = arg.as_str().unwrap();
                assert!(tool.schema["properties"][arg].is_object(), "{name} {arg}");
            }
        }
        assert!(list(true).len() < list(false).len());
        assert!(TWINS.iter().all(|name| find(name).is_some()));
        assert!(
            list(true)
                .iter()
                .all(|tool| tool["annotations"]["readOnlyHint"] == true)
        );
        // Of a tool whose argument is like the common one but may be anything.
        let channel = &find("get_telegram_members").unwrap().schema["properties"]["channel"];
        assert_eq!(channel["enum"], Value::Null);
    }

    #[test]
    fn arguments_are_checked_before_the_work() {
        let checks = |name: &str, given: Value| checked(find(name).unwrap(), &given);
        assert!(checks("get_issue", json!({"id": "DOM-1"})).is_ok());
        assert!(checks("get_workspace", Value::Null).is_ok());
        let left_out = checks("create_issue", json!({"title": "x", "text": null})).unwrap();
        assert!(!left_out.0.contains_key("text"));
        for (name, wrong) in [
            ("get_issue", json!({})),
            ("get_issue", json!({"id": 5})),
            ("get_issue", json!({"id": "DOM-1", "more": true})),
            ("get_issue", json!([])),
            ("create_issue", json!({"title": "x", "add_label": ["a", 1]})),
            ("list_posts", json!({"stage": "gone"})),
        ] {
            assert!(checks(name, wrong.clone()).is_err(), "{name} {wrong}");
        }
    }

    #[test]
    fn an_id_stays_one_part_of_the_address() {
        assert_eq!(part(" DOM-12 "), "DOM-12");
        assert_eq!(part("../agents?x=1"), "%2E%2E%2Fagents%3Fx%3D1");
        assert_eq!(
            with_query("/issues", &[("q", Some("a&b".into())), ("status", None)]),
            "/issues?q=a%26b"
        );
        assert_eq!(with_query("/issues", &[("q", None)]), "/issues");
    }

    #[test]
    fn a_picture_keeps_or_gets_its_extension() {
        assert_eq!(file_name("shot.PNG", "image/jpeg"), "shot.PNG");
        assert_eq!(file_name("shot", "image/jpeg"), "shot.jpg");
        assert_eq!(file_name("", "application/zip"), "file");
    }

    #[test]
    fn a_long_answer_is_cut_between_letters() {
        let cut = text_of("я".repeat(MAX_TEXT + 1));
        assert!(cut["text"].as_str().unwrap().ends_with("cut off."));
        assert_eq!(text_of("я".into())["text"], "я");
    }

    #[test]
    fn a_day_and_an_amount_are_read() {
        let args = |given: Value| Args(given.as_object().unwrap().clone());
        let remind = |at: &str| reminder(&args(json!({ "remind": at }))).ok().flatten();
        assert_eq!(remind("2026-12-01"), Some(json!("2026-12-01T09:00:00Z")));
        assert_eq!(remind("none"), Some(Value::Null));
        assert_eq!(remind("tomorrow"), None);
        let worth = |given: &str| amount(&args(json!({ "amount": given }))).ok().flatten();
        assert_eq!(
            worth("1500.5 usd"),
            Some(json!({"value": 1500.5, "currency": "USD"}))
        );
        assert_eq!(worth("none"), Some(Value::Null));
        assert_eq!(worth("much"), None);
    }
}
