//! Whom a comment calls: "@name" of an agent, as its name is on the site. Mentions are read only here:
//! the site highlights and the tray app obeys what is found.

use crate::User;

/// The agents called in a Markdown text, each once, in the order they are called.
pub fn find(body: &str, agents: &[User]) -> Vec<User> {
    let mut found: Vec<User> = Vec::new();
    for piece in outside_code(body) {
        for (at, _) in piece.match_indices('@') {
            // An address or a path, such as "me@codex".
            if piece[..at].ends_with(|c: char| in_word(c) || c == '.') {
                continue;
            }
            let called = agents
                .iter()
                .filter(|agent| starts_with_name(&piece[at + 1..], &agent.name))
                // "@Claude Mac" is not for "Claude".
                .max_by_key(|agent| agent.name.len());
            if let Some(agent) = called
                && !found.contains(agent)
            {
                found.push(agent.clone());
            }
        }
    }
    found
}

fn in_word(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// The whole name, whatever its case: "codex" starts "Codex, look", but not "codex-cli".
fn starts_with_name(text: &str, name: &str) -> bool {
    let mut chars = text.chars();
    name.chars().all(|n| {
        chars
            .next()
            .is_some_and(|c| c.to_lowercase().eq(n.to_lowercase()))
    }) && !chars.next().is_some_and(|c| in_word(c) || c == '-')
}

/// The text without its code spans and fenced blocks.
fn outside_code(body: &str) -> Vec<&str> {
    let mut pieces = Vec::new();
    let mut rest = body;
    while let Some(open) = rest.find('`') {
        let ticks = ticks(&rest[open..]);
        let code = &rest[open + ticks..];
        let end = match ticks {
            1 | 2 => closing(code.split("\n\n").next().unwrap_or(code), ticks),
            // A fence left open goes on to the end.
            _ => closing(code, ticks).or(Some(code.len())),
        };
        pieces.push(&rest[..open]);
        rest = &code[end.unwrap_or(0)..];
    }
    pieces.push(rest);
    pieces
}

fn ticks(text: &str) -> usize {
    text.len() - text.trim_start_matches('`').len()
}

/// Where the code closed by exactly this many backticks ends, the backticks included.
fn closing(code: &str, count: usize) -> Option<usize> {
    let mut at = 0;
    while let Some(next) = code[at..].find('`') {
        let run = ticks(&code[at + next..]);
        at += next + run;
        if run == count {
            return Some(at);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn called(body: &str) -> Vec<String> {
        let agents = ["Claude", "Claude Mac", "Codex", "Домовой"].map(|name| User {
            id: Uuid::new_v4(),
            name: name.into(),
            kind: "app".into(),
        });
        find(body, &agents).into_iter().map(|a| a.name).collect()
    }

    #[test]
    fn agents_are_called_by_their_whole_name_in_any_case() {
        assert_eq!(called("@codex, look"), ["Codex"]);
        assert_eq!(called("ask @CODEX."), ["Codex"]);
        assert_eq!(called("(@домовой)"), ["Домовой"]);
        assert_eq!(called("@claude mac, look"), ["Claude Mac"]);
        assert_eq!(called("@claude machine"), ["Claude"]);
        assert!(called("codex @codex-cli @codexes @code me@codex a.@codex @").is_empty());
    }

    #[test]
    fn mentions_keep_their_order_and_do_not_repeat() {
        assert_eq!(called("@codex and @claude, @Codex"), ["Codex", "Claude"]);
    }

    #[test]
    fn code_calls_nobody() {
        assert!(called("`@codex` and ``a ` @codex``").is_empty());
        assert!(called("```\n@codex `x`\n```").is_empty());
        assert!(called("```\n@codex").is_empty());
        assert_eq!(called("```\nx\n```\n@codex"), ["Codex"]);
        assert_eq!(called("a ` stray one @codex"), ["Codex"]);
        assert_eq!(called("a ` stray\n\n@codex runs `x`"), ["Codex"]);
    }
}
