//! What a post to Telegram consists of, and the Bot API's limits on it ("Telegram posts" in `docs/api.md`). The API
//! checks a post here before it may go out, so that the service `telegram/` does not learn of a mistake from Telegram.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const MAX_MEDIA: usize = 10;
pub const MAX_TEXT: usize = 4096;
pub const MAX_CAPTION: usize = 1024;
pub const MAX_PHOTO: i64 = 10 * 1024 * 1024;
/// What a bot may upload through the public Bot API.
pub const MAX_FILE: i64 = 50 * 1024 * 1024;
const MAX_ROWS: usize = 10;
const MAX_ROW: usize = 8;
const MAX_OPTIONS: usize = 10;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Photo,
    Video,
    Animation,
    Document,
    Audio,
}

impl MediaKind {
    pub fn name(self) -> &'static str {
        match self {
            MediaKind::Photo => "photo",
            MediaKind::Video => "video",
            MediaKind::Animation => "animation",
            MediaKind::Document => "document",
            MediaKind::Audio => "audio",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Media {
    pub attachment_id: Uuid,
    pub kind: MediaKind,
    #[serde(default)]
    pub spoiler: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Poll {
    pub question: String,
    pub options: Vec<String>,
    #[serde(default)]
    pub multiple: bool,
    /// The right answer of a quiz, from zero.
    #[serde(default)]
    pub correct: Option<usize>,
    #[serde(default)]
    pub explanation: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Button {
    pub text: String,
    pub url: String,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LinkPreview {
    #[default]
    Auto,
    Off,
    Above,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PostContent {
    pub text: String,
    pub media: Vec<Media>,
    pub poll: Option<Poll>,
    pub buttons: Vec<Vec<Button>>,
    pub silent: bool,
    pub protect: bool,
    pub pin: bool,
    pub caption_above: bool,
    pub link_preview: LinkPreview,
}

/// A file of the issue, as far as Telegram cares.
pub struct File {
    pub id: Uuid,
    pub size: i64,
}

impl PostContent {
    /// The Bot API's limits; `files` are the issue's files. A draft may be empty, a post that goes out may not.
    pub fn check(&self, files: &[File], whole: bool) -> Result<(), &'static str> {
        let media = &self.media;
        if media.len() > MAX_MEDIA {
            return Err("A post can have up to 10 files.");
        }
        for item in media {
            let file = files
                .iter()
                .find(|file| file.id == item.attachment_id)
                .ok_or("A post file must be an attachment of this issue.")?;
            if item.kind == MediaKind::Photo && file.size > MAX_PHOTO {
                return Err(
                    "A photo in Telegram can be up to 10 MB. Send it as a document or make it smaller.",
                );
            }
            if file.size > MAX_FILE {
                return Err("A bot can upload files of up to 50 MB to Telegram.");
            }
        }
        if media.len() > 1 {
            let kinds = |kind| media.iter().filter(|m| m.kind == kind).count();
            if kinds(MediaKind::Animation) > 0 {
                return Err(
                    "A GIF cannot be part of an album. It has to be the only file of the post.",
                );
            }
            for kind in [MediaKind::Audio, MediaKind::Document] {
                let count = kinds(kind);
                if count > 0 && count < media.len() {
                    return Err(
                        "Audio files and documents can share an album only with files of the same type.",
                    );
                }
            }
        }
        let limit = if media.is_empty() {
            MAX_TEXT
        } else {
            MAX_CAPTION
        };
        if html_length(&self.text)? > limit {
            return Err(if media.is_empty() {
                "The post text takes up to 4,096 characters."
            } else {
                "A media caption takes up to 1,024 characters."
            });
        }
        if !self.buttons.is_empty() {
            if media.len() > 1 {
                return Err("An album cannot have buttons. Keep one file or remove the buttons.");
            }
            if self.buttons.len() > MAX_ROWS
                || self
                    .buttons
                    .iter()
                    .any(|row| row.is_empty() || row.len() > MAX_ROW)
            {
                return Err("There can be up to 10 rows of buttons, with 1 to 8 in a row.");
            }
            for button in self.buttons.iter().flatten() {
                let text = button.text.trim();
                if text.is_empty() || text.chars().count() > 64 {
                    return Err("A button label takes 1 to 64 characters.");
                }
                let url = button.url.trim();
                if !(url.starts_with("https://") || url.starts_with("tg://")) || url.len() > 2048 {
                    return Err("A button link must start with https:// or tg://.");
                }
            }
        }
        if let Some(poll) = &self.poll {
            let question = poll.question.trim().chars().count();
            if question == 0 || question > 300 {
                return Err("A poll question takes 1 to 300 characters.");
            }
            if poll.options.len() < 2 || poll.options.len() > MAX_OPTIONS {
                return Err("A poll needs 2 to 10 answers.");
            }
            if poll.options.iter().any(|option| {
                let length = option.trim().chars().count();
                length == 0 || length > 100
            }) {
                return Err("A poll answer takes 1 to 100 characters.");
            }
            if let Some(correct) = poll.correct {
                if correct >= poll.options.len() {
                    return Err("The correct answer of a quiz must be one of its answers.");
                }
                if poll.multiple {
                    return Err("A quiz takes only one answer.");
                }
            } else if !poll.explanation.is_empty() {
                return Err("Only a quiz can have an explanation.");
            }
            if poll.explanation.chars().count() > 200 {
                return Err("A quiz explanation takes up to 200 characters.");
            }
        }
        if whole && self.text.trim().is_empty() && media.is_empty() && self.poll.is_none() {
            return Err("The post has no text, files or poll.");
        }
        Ok(())
    }
}

/// Tags Telegram's HTML knows, and the attributes each may have.
const TAGS: [(&str, &[&str]); 16] = [
    ("b", &[]),
    ("strong", &[]),
    ("i", &[]),
    ("em", &[]),
    ("u", &[]),
    ("ins", &[]),
    ("s", &[]),
    ("strike", &[]),
    ("del", &[]),
    ("span", &["class"]),
    ("tg-spoiler", &[]),
    ("a", &["href"]),
    ("code", &["class"]),
    ("pre", &[]),
    ("blockquote", &["expandable"]),
    ("tg-emoji", &["emoji-id"]),
];

/// The length Telegram counts, in UTF-16 units without the markup; an error if the markup is not Telegram's.
pub fn html_length(html: &str) -> Result<usize, &'static str> {
    const BAD: &str = "The text takes Telegram's HTML: b, i, u, s, a, code, pre, blockquote, tg-spoiler, \
                       tg-emoji. Write <, > and & as &lt;, &gt; and &amp;.";
    let mut open: Vec<&str> = Vec::new();
    let mut length = 0;
    let mut rest = html;
    while let Some(c) = rest.chars().next() {
        match c {
            '<' => {
                let end = rest.find('>').ok_or(BAD)?;
                let tag = &rest[1..end];
                rest = &rest[end + 1..];
                if let Some(name) = tag.strip_prefix('/') {
                    if open.pop() != Some(name.trim()) {
                        return Err(BAD);
                    }
                    continue;
                }
                let (name, written) = tag.split_once(char::is_whitespace).unwrap_or((tag, ""));
                let (known, allowed) = TAGS.iter().find(|(known, _)| *known == name).ok_or(BAD)?;
                for attribute in attributes(written).ok_or(BAD)? {
                    if !allowed.contains(&attribute) {
                        return Err(BAD);
                    }
                }
                if *known == "span" && !written.contains("tg-spoiler") {
                    return Err(BAD);
                }
                open.push(known);
            }
            '>' => return Err(BAD),
            '&' => {
                let end = rest.find(';').filter(|end| *end <= 10).ok_or(BAD)?;
                let entity = &rest[1..end];
                let known = matches!(entity, "lt" | "gt" | "amp" | "quot")
                    || entity
                        .strip_prefix("#x")
                        .map(|hex| u32::from_str_radix(hex, 16))
                        .or_else(|| entity.strip_prefix('#').map(str::parse::<u32>))
                        .is_some_and(|code| code.ok().and_then(char::from_u32).is_some());
                if !known {
                    return Err(BAD);
                }
                length += 1;
                rest = &rest[end + 1..];
            }
            _ => {
                length += c.len_utf16();
                rest = &rest[c.len_utf8()..];
            }
        }
    }
    if open.is_empty() {
        Ok(length)
    } else {
        Err(BAD)
    }
}

/// The names of `name="value"` or bare `name` attributes; `None` if they are not written so.
fn attributes(text: &str) -> Option<Vec<&str>> {
    let mut names = Vec::new();
    let mut rest = text.trim();
    while !rest.is_empty() {
        let end = rest
            .find(|c: char| c == '=' || c.is_whitespace())
            .unwrap_or(rest.len());
        let name = &rest[..end];
        if name.is_empty() {
            return None;
        }
        names.push(name);
        rest = rest[end..].trim_start();
        if let Some(value) = rest.strip_prefix('=') {
            let value = value.trim_start();
            let quote = value.chars().next().filter(|c| *c == '"' || *c == '\'')?;
            let close = value[1..].find(quote)?;
            rest = value[close + 2..].trim_start();
        }
    }
    Some(names)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(size: i64) -> (Uuid, File) {
        let id = Uuid::new_v4();
        (id, File { id, size })
    }

    #[test]
    fn counts_text_without_markup_in_utf16() {
        assert_eq!(html_length("<b>Привет</b> &amp; 👋").unwrap(), 11);
        assert_eq!(
            html_length(r#"<a href="https://x.y">x</a><span class="tg-spoiler">s</span>"#).unwrap(),
            2
        );
        assert_eq!(
            html_length("<blockquote expandable>q</blockquote>").unwrap(),
            1
        );
        assert_eq!(
            html_length("<pre><code class=\"language-rust\">f</code></pre>").unwrap(),
            1
        );
    }

    #[test]
    fn refuses_markup_that_telegram_does_not_know() {
        for bad in [
            "<br>",
            "<b>open",
            "<b><i>x</b></i>",
            "a < b",
            "a > b",
            "&nbsp;",
            "& alone",
            "<a onclick=\"x\">x</a>",
            "<span>x</span>",
        ] {
            assert!(html_length(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn keeps_albums_and_buttons_within_the_bot_api() {
        let (a, fa) = file(1000);
        let (b, fb) = file(1000);
        let files = [fa, fb];
        let photo = |id| Media {
            attachment_id: id,
            kind: MediaKind::Photo,
            spoiler: false,
        };
        let mut post = PostContent {
            text: "Hi".into(),
            media: vec![photo(a), photo(b)],
            ..Default::default()
        };
        assert!(post.check(&files, true).is_ok());
        post.buttons = vec![vec![Button {
            text: "Open".into(),
            url: "https://example.com".into(),
        }]];
        assert!(post.check(&files, true).is_err());
        post.media.pop();
        assert!(post.check(&files, true).is_ok());
        post.media[0].kind = MediaKind::Audio;
        post.media.push(photo(b));
        post.buttons.clear();
        assert!(post.check(&files, true).is_err());
        post.media[0].attachment_id = Uuid::new_v4();
        assert!(post.check(&files, true).is_err());
    }

    #[test]
    fn an_empty_post_is_only_a_draft() {
        let post = PostContent::default();
        assert!(post.check(&[], false).is_ok());
        assert!(post.check(&[], true).is_err());
    }

    #[test]
    fn a_quiz_has_one_right_answer() {
        let mut post = PostContent {
            poll: Some(Poll {
                question: "?".into(),
                options: vec!["a".into(), "b".into()],
                multiple: false,
                correct: Some(1),
                explanation: "b".into(),
            }),
            ..Default::default()
        };
        assert!(post.check(&[], true).is_ok());
        post.poll.as_mut().unwrap().correct = Some(2);
        assert!(post.check(&[], true).is_err());
    }
}
