//! Placeholder expansion for the argv templates the language table stores.

use super::ExpandError;

pub(super) struct Context<'a> {
    pub(super) sources: &'a [String],
    pub(super) executable: &'a str,
    pub(super) main: &'a str,
    pub(super) args: &'a [String],
    pub(super) position: usize,
}

pub(super) fn expand(template: &[String], context: &Context) -> Result<Vec<String>, ExpandError> {
    let mut argv = Vec::new();
    for element in template {
        if element == "{sources}" {
            argv.extend(context.sources.iter().cloned());
        } else if element == "{args}" {
            argv.extend(context.args.iter().cloned());
        } else if let Some((fixed, suffix)) = packaged(element) {
            argv.push(fixed.to_owned());
            argv.extend(context.sources.iter().skip(1).map(|source| format!("{}{suffix}", stem(source))));
        } else {
            argv.push(expand_element(element, context)?);
        }
    }
    Ok(argv)
}

fn packaged(element: &str) -> Option<(&str, &str)> {
    let inner = element.strip_prefix("{packaged:")?.strip_suffix('}')?;
    inner.split_once(':')
}

fn expand_element(element: &str, context: &Context) -> Result<String, ExpandError> {
    let mut out = String::new();
    let mut rest = element;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let close = rest[open..]
            .find('}')
            .ok_or_else(|| ExpandError::UnknownToken(element.to_owned()))?;
        out.push_str(&resolve(&rest[open + 1..open + close], context)?);
        rest = &rest[open + close + 1..];
    }
    out.push_str(rest);
    Ok(out)
}

fn resolve(token: &str, context: &Context) -> Result<String, ExpandError> {
    let (name, index) = match token.split_once(':') {
        Some((name, index)) => (
            name,
            Some(index.parse::<usize>().map_err(|_| ExpandError::UnknownToken(token.to_owned()))?),
        ),
        None => (token, None),
    };
    let position = index.unwrap_or(context.position);
    let source = || context.sources.get(position).ok_or(ExpandError::MissingSource(position));
    Ok(match name {
        "exe" => context.executable.to_owned(),
        "exe_q" => shell_quote(context.executable),
        "main" => context.main.to_owned(),
        "arg" => context.args.get(position).cloned().ok_or(ExpandError::MissingArgument(position))?,
        "src" => source()?.clone(),
        "base" => basename(source()?).to_owned(),
        "stem" => stem(source()?),
        "cap" => cap(source()?),
        _ => return Err(ExpandError::UnknownToken(token.to_owned())),
    })
}

fn basename(path: &str) -> &str {
    match path.rfind('/') {
        Some(index) => &path[index + 1..],
        None => path,
    }
}

fn stem(path: &str) -> String {
    let base = basename(path);
    match base.rfind('.') {
        Some(0) | None => base.to_owned(),
        Some(index) => base[..index].to_owned(),
    }
}

fn cap(path: &str) -> String {
    let base = basename(path);
    let mut letters = base.chars();
    let first: String = letters.next().map(|letter| letter.to_uppercase().collect()).unwrap_or_default();
    format!("{}{}{}", &path[..path.len() - base.len()], first, letters.as_str())
}

/// Python's shlex.quote, which the Java class applies to the jar filename it hands to the shell.
fn shell_quote(text: &str) -> String {
    let safe = !text.is_empty()
        && text
            .chars()
            .all(|letter| letter.is_alphanumeric() || letter == '_' || "@%+=:,./-".contains(letter));
    if safe {
        text.to_owned()
    } else {
        format!("'{}'", text.replace('\'', "'\"'\"'"))
    }
}
