//! Asynchronous provider tasks. Keep chargeable options here, never forward arbitrary HTTP arguments.
use super::{Services, UNAVAILABLE, budget::Cost};
use crate::{E, R, text};
use reqwest::{Method, RequestBuilder};
use serde::Deserialize;
use serde_json::{Value, json};

// The variant names are the tool names agents send.
#[allow(clippy::enum_variant_names)]
#[derive(Deserialize)]
#[serde(tag = "tool", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Input {
    ScenarioModel {
        model: String,
    },
    ScenarioTrain {
        model: String,
    },
    ScenarioGenerate {
        model: String,
        style: Option<String>,
        text: String,
        seed: Option<u32>,
    },
    ScenarioJob {
        task: String,
    },
    ScenarioAsset {
        asset: String,
    },
}

pub(super) struct Job {
    method: Method,
    path: String,
    body: Value,
}

fn id(s: &str) -> R<&str> {
    if s.is_empty()
        || s.len() > 160
        || !s
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_-.".contains(&c))
        || s == "."
        || s == ".."
    {
        return Err(E::Bad("Check the resource ID."));
    }
    Ok(s)
}

impl Input {
    pub(super) fn prepare(self) -> R<Job> {
        use Input::*;
        let prompt = |s: &str, max| text(s, max, "Check the length of the description.");
        let scenario = |path: String, method, body| Job { path, method, body };
        Ok(match self {
            ScenarioModel { model } => {
                scenario(format!("models/{}", id(&model)?), Method::GET, Value::Null)
            }
            ScenarioTrain { model } if model.starts_with("model_") => scenario(
                format!("models/{}/train", id(&model)?),
                Method::PUT,
                json!({}),
            ),
            ScenarioGenerate {
                model,
                style,
                text,
                seed,
            } => {
                let mut body = json!({"prompt":prompt(&text,2000)?,"numOutputs":1});
                if let Some(style) = style {
                    body["modelId"] = json!(id(&style)?);
                }
                if let Some(seed) = seed {
                    body["seed"] = json!(seed);
                }
                scenario(
                    format!("generate/custom/{}", id(&model)?),
                    Method::POST,
                    body,
                )
            }
            ScenarioJob { task } => {
                scenario(format!("jobs/{}", id(&task)?), Method::GET, Value::Null)
            }
            ScenarioAsset { asset } => {
                scenario(format!("assets/{}", id(&asset)?), Method::GET, Value::Null)
            }
            _ => return Err(E::Bad("Check the operation's parameters.")),
        })
    }
}

impl Job {
    pub(super) fn price(&self) -> Cost<'_> {
        if self.method == Method::GET {
            Cost::Read
        } else {
            Cost::Scenario(self)
        }
    }

    pub(super) fn request(&self, cfg: &Services, key: &str) -> RequestBuilder {
        let (user, secret) = key.split_once(':').unwrap_or_default();
        let req = cfg
            .http
            .request(
                self.method.clone(),
                format!("{}/v1/{}", cfg.scenario, self.path),
            )
            .basic_auth(user, Some(secret));
        if self.method == Method::GET {
            req
        } else {
            req.json(&self.body)
        }
    }

    pub(super) async fn send(&self, cfg: &Services, key: &str) -> R<Value> {
        let res = self
            .request(cfg, key)
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|_| UNAVAILABLE)?;
        if !res.status().is_success() {
            return Err(UNAVAILABLE);
        }
        res.json().await.map_err(|_| UNAVAILABLE)
    }
}
