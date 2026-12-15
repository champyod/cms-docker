//! The ranking credential the proxy posts with: the template carries no pair, so the URL's userinfo
//! is rendered from the environment and a deploy that cannot supply one stops here instead of
//! posting under a placeholder.

use super::{map_lines, url_encode};

const USER: &str = "CMS_RANKING_USERNAME";
const PASSWORD: &str = "CMS_RANKING_PASSWORD";

pub(super) fn rerender<F>(text: &str, env: F) -> Result<String, String>
where
    F: Fn(&str) -> Option<String>,
{
    let Some(line) = text.lines().find(|line| is_ranking_key(line)) else {
        return Ok(text.to_string());
    };
    if carries_credentials(line) {
        return Ok(text.to_string());
    }
    let user = pair_value(&env, USER)?;
    let password = pair_value(&env, PASSWORD)?;
    let mut done = false;
    Ok(map_lines(text, |line| {
        if done || !is_ranking_key(line) {
            return None;
        }
        done = true;
        Some(prefixed(line, &user, &password))
    }))
}

fn is_ranking_key(line: &str) -> bool {
    line.trim_start()
        .strip_prefix("rankings")
        .is_some_and(|rest| rest.trim_start().starts_with('='))
}

fn carries_credentials(line: &str) -> bool {
    let Some((_, value)) = line.split_once('=') else {
        return false;
    };
    let bytes = value.as_bytes();
    bytes
        .iter()
        .enumerate()
        .any(|(index, byte)| *byte == b'@' && index > 0 && bytes[index - 1] != b'/')
}

fn pair_value<F>(env: &F, name: &str) -> Result<String, String>
where
    F: Fn(&str) -> Option<String>,
{
    env(name).filter(|value| !value.is_empty()).ok_or_else(|| {
        format!(
            "{name} is unset, and the rankings URL needs the {USER}:{PASSWORD} pair — set both; the credential is rendered from the environment, never read from this repository"
        )
    })
}

/// Only the URL changes: the userinfo is replaced in place and every other byte of the line stays.
fn prefixed(line: &str, user: &str, password: &str) -> String {
    let Some(start) = line.find("http://") else {
        return line.to_string();
    };
    let end = line[start..]
        .find(['"', '\'', ' '])
        .map(|offset| start + offset)
        .unwrap_or(line.len());
    let rest = without_userinfo(&line[start + "http://".len()..end]);
    let userinfo = format!("{}:{}", url_encode(user), url_encode(password));
    format!("{}http://{userinfo}@{rest}{}", &line[..start], &line[end..])
}

fn without_userinfo(rest: &str) -> &str {
    let slash = rest.find('/').unwrap_or(rest.len());
    match rest[..slash].rfind('@') {
        Some(index) => &rest[index + 1..],
        None => rest,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEMPLATE: &str =
        "[proxy_service]\nrankings = [\"http://cms-ranking-web-server:8890/\"]\n# If any\n";

    fn env(
        user: Option<&'static str>,
        password: Option<&'static str>,
    ) -> impl Fn(&str) -> Option<String> {
        move |name| match name {
            USER => user.map(str::to_string),
            PASSWORD => password.map(str::to_string),
            _ => None,
        }
    }

    #[test]
    fn the_pair_become_the_userinfo_of_the_first_ranking_url() {
        let out = rerender(TEMPLATE, env(Some("cmsranking"), Some("RankingPinnedPw")))
            .expect("the pair is set");
        assert_eq!(
            out,
            "[proxy_service]\nrankings = [\"http://cmsranking:RankingPinnedPw@cms-ranking-web-server:8890/\"]\n# If any\n"
        );
    }

    #[test]
    fn a_url_that_already_carries_credentials_is_left_as_it_is() {
        let text = "[proxy_service]\nrankings = [\"http://old:secret@host:8890/\"]\n";
        let out = rerender(text, env(None, None)).expect("a credentialed URL needs no pair");
        assert_eq!(out, text);
    }

    #[test]
    fn an_unset_pair_refuses_and_names_both_variables() {
        let error = rerender(TEMPLATE, env(None, None)).expect_err("the pair is unset");
        assert!(error.contains(USER), "{error}");
        assert!(error.contains(PASSWORD), "{error}");
    }

    #[test]
    fn a_config_without_a_ranking_url_is_left_alone() {
        let text = "[global]\ntemp_dir = \"/tmp\"\n";
        let out = rerender(text, env(None, None)).expect("nothing to authenticate");
        assert_eq!(out, text);
    }

    #[test]
    fn the_userinfo_is_percent_encoded_so_one_url_survives_a_password_with_punctuation() {
        let text = "[proxy_service]\nrankings = [\"http://host:8890/\"]\n";
        let out = rerender(text, env(Some("a b"), Some("p@ss:word"))).expect("the pair is set");
        assert!(
            out.contains("http://a%20b:p%40ss%3Aword@host:8890/"),
            "{out}"
        );
    }
}
