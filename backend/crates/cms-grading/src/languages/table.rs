//! Just enough TOML for the generated language table: headers, text, booleans, counts, and the two
//! array shapes it emits (a list of strings and a list of string lists).

/// Splits `a, b[c], "d,e"` on the commas that separate items.
fn items(input: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    let mut escaped = false;
    let mut depth = 0usize;
    for letter in input.chars() {
        if escaped {
            current.push(letter);
            escaped = false;
            continue;
        }
        match letter {
            '\\' if quoted => {
                current.push(letter);
                escaped = true;
            }
            '"' => {
                quoted = !quoted;
                current.push(letter);
            }
            '[' if !quoted => {
                depth += 1;
                current.push(letter);
            }
            ']' if !quoted => {
                depth = depth.saturating_sub(1);
                current.push(letter);
            }
            ',' if !quoted && depth == 0 => {
                out.push(current.trim().to_owned());
                current.clear();
            }
            other => current.push(other),
        }
    }
    if !current.trim().is_empty() {
        out.push(current.trim().to_owned());
    }
    out
}

fn unwrap_brackets(input: &str) -> Result<&str, String> {
    input
        .trim()
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .ok_or_else(|| format!("expected an array, got {input}"))
}

/// A quoted basic string with the two escapes the generator writes.
pub fn text(input: &str) -> Result<String, String> {
    let inner = input
        .trim()
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
        .ok_or_else(|| format!("expected a quoted string, got {input}"))?;
    let mut out = String::new();
    let mut letters = inner.chars();
    while let Some(letter) = letters.next() {
        if letter != '\\' {
            out.push(letter);
            continue;
        }
        match letters.next() {
            Some('\\') => out.push('\\'),
            Some('"') => out.push('"'),
            Some(other) => return Err(format!("unsupported escape \\{other} in {input}")),
            None => return Err(format!("dangling escape in {input}")),
        }
    }
    Ok(out)
}

pub fn boolean(input: &str) -> Result<bool, String> {
    match input.trim() {
        "true" => Ok(true),
        "false" => Ok(false),
        other => Err(format!("expected true or false, got {other}")),
    }
}

pub fn count(input: &str) -> Result<usize, String> {
    input
        .trim()
        .parse()
        .map_err(|_| format!("expected a number, got {input}"))
}

pub fn texts(input: &str) -> Result<Vec<String>, String> {
    let inner = unwrap_brackets(input)?;
    items(inner).iter().map(|item| text(item)).collect()
}

pub fn command_lists(input: &str) -> Result<Vec<Vec<String>>, String> {
    let inner = unwrap_brackets(input)?;
    items(inner).iter().map(|item| texts(item)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_items_around_quoted_commas_and_nested_brackets() {
        assert_eq!(items("\"a,b\", [\"c\", \"d\"]"), vec!["\"a,b\"", "[\"c\", \"d\"]"]);
    }

    #[test]
    fn reads_the_shapes_the_generator_writes() {
        assert_eq!(texts("[\"a\\\"b\", \"c\"]").unwrap(), vec!["a\"b", "c"]);
        assert_eq!(texts("[]").unwrap(), Vec::<String>::new());
        assert_eq!(command_lists("[[]]").unwrap(), vec![Vec::<String>::new()]);
        assert_eq!(
            command_lists("[[\"a\"], [\"b\", \"c\"]]").unwrap(),
            vec![vec!["a"], vec!["b", "c"]]
        );
    }

    #[test]
    fn rejects_an_unquoted_value() {
        assert!(text("plain").is_err());
        assert!(boolean("yes").is_err());
        assert!(count("x").is_err());
    }
}
