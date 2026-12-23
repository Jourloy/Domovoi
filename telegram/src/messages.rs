//! A post as the Bot API requests that publish it or bring the published messages up to date. Files are named here by
//! their place in `media`; the caller attaches their bytes.

use domovoi::post_content::{LinkPreview, MediaKind, PostContent};
use serde_json::{Map, Value, json};

pub struct Request {
    pub method: &'static str,
    pub body: Value,
    /// The field each file goes under, and its place in `media`.
    pub files: Vec<(String, usize)>,
    /// Which published message the request changes: its place among the message ids.
    pub message: Option<usize>,
}

fn keyboard(content: &PostContent) -> Value {
    if content.buttons.is_empty() {
        return Value::Null;
    }
    json!({"inline_keyboard": content.buttons.iter().map(|row| row.iter()
        .map(|button| json!({"text": button.text.trim(), "url": button.url.trim()}))
        .collect::<Vec<_>>()).collect::<Vec<_>>()})
}

fn link_preview(content: &PostContent) -> Value {
    match content.link_preview {
        LinkPreview::Auto => Value::Null,
        LinkPreview::Off => json!({"is_disabled": true}),
        LinkPreview::Above => json!({"show_above_text": true}),
    }
}

fn method(kind: MediaKind) -> &'static str {
    match kind {
        MediaKind::Photo => "sendPhoto",
        MediaKind::Video => "sendVideo",
        MediaKind::Animation => "sendAnimation",
        MediaKind::Document => "sendDocument",
        MediaKind::Audio => "sendAudio",
    }
}

/// Spoilers and a caption above the media are only for these.
fn visual(kind: MediaKind) -> bool {
    matches!(
        kind,
        MediaKind::Photo | MediaKind::Video | MediaKind::Animation
    )
}

/// An item of an album or of `editMessageMedia`; the first carries the caption.
fn input_media(content: &PostContent, index: usize) -> Value {
    let item = &content.media[index];
    let mut media = json!({"type": item.kind.name(), "media": format!("attach://f{index}")});
    if index == 0 && !content.text.trim().is_empty() {
        media["caption"] = json!(content.text);
        media["parse_mode"] = json!("HTML");
    }
    if visual(item.kind) {
        if item.spoiler {
            media["has_spoiler"] = json!(true);
        }
        if content.caption_above {
            media["show_caption_above_media"] = json!(true);
        }
    }
    media
}

fn clean(body: Value) -> Value {
    match body {
        Value::Object(map) => Value::Object(
            map.into_iter()
                .filter(|(_, value)| !value.is_null() && *value != json!(false))
                .collect::<Map<_, _>>(),
        ),
        other => other,
    }
}

/// The requests that publish the post, in order: text or media, then the poll.
pub fn publish(content: &PostContent, chat: i64) -> Vec<Request> {
    let common = json!({
        "chat_id": chat,
        "disable_notification": content.silent,
        "protect_content": content.protect,
    });
    let with = |extra: Value| {
        let mut body = common.clone();
        for (key, value) in extra.as_object().into_iter().flatten() {
            body[key] = value.clone();
        }
        clean(body)
    };
    let text = !content.text.trim().is_empty();
    let mut requests = Vec::new();
    match content.media.len() {
        0 if text => requests.push(Request {
            method: "sendMessage",
            body: with(json!({
                "text": content.text, "parse_mode": "HTML",
                "link_preview_options": link_preview(content), "reply_markup": keyboard(content),
            })),
            files: vec![],
            message: None,
        }),
        0 => {}
        1 => {
            let item = &content.media[0];
            let field = item.kind.name().to_owned();
            // A single file goes under its own field, not as attach://.
            let mut body = json!({"reply_markup": keyboard(content)});
            if text {
                body["caption"] = json!(content.text);
                body["parse_mode"] = json!("HTML");
            }
            if visual(item.kind) {
                body["has_spoiler"] = json!(item.spoiler);
                body["show_caption_above_media"] = json!(content.caption_above);
            }
            requests.push(Request {
                method: method(item.kind),
                body: with(body),
                files: vec![(field, 0)],
                message: None,
            });
        }
        count => requests.push(Request {
            method: "sendMediaGroup",
            body: with(
                json!({"media": (0..count).map(|i| input_media(content, i)).collect::<Vec<_>>()}),
            ),
            files: (0..count).map(|i| (format!("f{i}"), i)).collect(),
            message: None,
        }),
    }
    if let Some(poll) = &content.poll {
        let mut body = json!({
            "question": poll.question.trim(),
            "options": poll.options.iter().map(|o| json!({"text": o.trim()})).collect::<Vec<_>>(),
            "is_anonymous": true,
            "allows_multiple_answers": poll.multiple,
        });
        if let Some(correct) = poll.correct {
            body["type"] = json!("quiz");
            body["correct_option_id"] = json!(correct);
            if !poll.explanation.trim().is_empty() {
                body["explanation"] = json!(poll.explanation.trim());
            }
        }
        if requests.is_empty() {
            body["reply_markup"] = keyboard(content);
        }
        requests.push(Request {
            method: "sendPoll",
            body: with(body),
            files: vec![],
            message: None,
        });
    }
    requests
}

/// The edits that turn what was sent into what the post is now. The number and kinds of media and the poll are the
/// same: the API lets nothing else change after publishing.
pub fn edits(sent: &PostContent, now: &PostContent, chat: i64) -> Vec<Request> {
    let mut requests = Vec::new();
    let markup_changed = sent.buttons != now.buttons;
    if now.media.is_empty() {
        if !now.text.trim().is_empty() {
            if sent.text != now.text || markup_changed || sent.link_preview != now.link_preview {
                requests.push(Request {
                    method: "editMessageText",
                    body: clean(json!({
                        "chat_id": chat, "text": now.text, "parse_mode": "HTML",
                        "link_preview_options": link_preview(now), "reply_markup": keyboard(now),
                    })),
                    files: vec![],
                    message: Some(0),
                });
            }
        } else if markup_changed && now.poll.is_some() {
            requests.push(Request {
                method: "editMessageReplyMarkup",
                body: clean(json!({"chat_id": chat, "reply_markup": keyboard(now)})),
                files: vec![],
                message: Some(0),
            });
        }
        return requests;
    }
    let single = now.media.len() == 1;
    let caption_changed = sent.text != now.text || sent.caption_above != now.caption_above;
    let mut caption_sent = false;
    for (index, (old, new)) in sent.media.iter().zip(&now.media).enumerate() {
        if old == new {
            continue;
        }
        let mut body = json!({"chat_id": chat, "media": input_media(now, index)});
        if single {
            body["reply_markup"] = keyboard(now);
        }
        caption_sent |= index == 0;
        requests.push(Request {
            method: "editMessageMedia",
            body: clean(body),
            files: vec![(format!("f{index}"), index)],
            message: Some(index),
        });
    }
    if !caption_sent && (caption_changed || (single && markup_changed)) {
        let mut body = json!({
            "chat_id": chat, "caption": now.text, "parse_mode": "HTML",
            "show_caption_above_media": now.caption_above && visual(now.media[0].kind),
        });
        if single {
            body["reply_markup"] = keyboard(now);
        }
        requests.push(Request {
            method: "editMessageCaption",
            body: clean(body),
            files: vec![],
            message: Some(0),
        });
    }
    requests
}

/// The public link to a message: by the channel's username, or the `t.me/c/` link members of a private one open.
pub fn link(username: &str, chat: i64, message: i64) -> String {
    if !username.is_empty() {
        return format!("https://t.me/{username}/{message}");
    }
    match chat.to_string().strip_prefix("-100") {
        Some(id) => format!("https://t.me/c/{id}/{message}"),
        None => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use domovoi::post_content::{Button, Media, Poll};
    use uuid::Uuid;

    fn media(kind: MediaKind) -> Media {
        Media {
            attachment_id: Uuid::new_v4(),
            kind,
            spoiler: false,
        }
    }

    #[test]
    fn a_text_post_is_one_message_with_its_buttons() {
        let post = PostContent {
            text: "<b>Hi</b>".into(),
            buttons: vec![vec![Button {
                text: "Go".into(),
                url: "https://x.y".into(),
            }]],
            silent: true,
            link_preview: LinkPreview::Off,
            ..Default::default()
        };
        let requests = publish(&post, -1001);
        assert_eq!(requests.len(), 1);
        let body = &requests[0].body;
        assert_eq!(requests[0].method, "sendMessage");
        assert_eq!(body["parse_mode"], "HTML");
        assert_eq!(body["disable_notification"], true);
        assert!(body.get("protect_content").is_none());
        assert_eq!(body["link_preview_options"]["is_disabled"], true);
        assert_eq!(body["reply_markup"]["inline_keyboard"][0][0]["text"], "Go");
    }

    #[test]
    fn a_single_photo_goes_under_its_own_field() {
        let mut photo = media(MediaKind::Photo);
        photo.spoiler = true;
        let post = PostContent {
            text: "cap".into(),
            media: vec![photo],
            ..Default::default()
        };
        let requests = publish(&post, 1);
        assert_eq!(requests[0].method, "sendPhoto");
        assert_eq!(requests[0].files, vec![("photo".to_owned(), 0)]);
        assert!(requests[0].body.get("photo").is_none());
        assert_eq!(requests[0].body["caption"], "cap");
        assert_eq!(requests[0].body["has_spoiler"], true);
    }

    #[test]
    fn an_album_carries_the_caption_on_its_first_item_and_a_poll_follows() {
        let post = PostContent {
            text: "cap".into(),
            media: vec![media(MediaKind::Photo), media(MediaKind::Video)],
            poll: Some(Poll {
                question: "?".into(),
                options: vec!["a".into(), "b".into()],
                multiple: false,
                correct: Some(0),
                explanation: String::new(),
            }),
            ..Default::default()
        };
        let requests = publish(&post, 1);
        assert_eq!(requests[0].method, "sendMediaGroup");
        assert_eq!(requests[0].body["media"][0]["caption"], "cap");
        assert_eq!(requests[0].body["media"][1]["media"], "attach://f1");
        assert!(requests[0].body["media"][1].get("caption").is_none());
        assert_eq!(requests[1].method, "sendPoll");
        assert_eq!(requests[1].body["type"], "quiz");
        assert_eq!(requests[1].body["is_anonymous"], true);
    }

    #[test]
    fn an_edit_changes_only_what_differs() {
        let sent = PostContent {
            text: "a".into(),
            media: vec![media(MediaKind::Photo), media(MediaKind::Photo)],
            ..Default::default()
        };
        let mut now = sent.clone();
        assert!(edits(&sent, &now, 1).is_empty());
        now.text = "b".into();
        let requests = edits(&sent, &now, 1);
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].method, "editMessageCaption");
        now.media[1] = media(MediaKind::Photo);
        let requests = edits(&sent, &now, 1);
        assert_eq!(requests[0].method, "editMessageMedia");
        assert_eq!(requests[0].message, Some(1));
        assert_eq!(requests[1].method, "editMessageCaption");
        now.media[0] = media(MediaKind::Photo);
        let requests = edits(&sent, &now, 1);
        assert_eq!(requests.len(), 2);
        assert_eq!(requests[0].body["media"]["caption"], "b");
    }

    #[test]
    fn links_lead_to_the_message() {
        assert_eq!(link("news", -1001, 5), "https://t.me/news/5");
        assert_eq!(link("", -1001234, 5), "https://t.me/c/1234/5");
        assert_eq!(link("", -42, 5), "");
    }
}
