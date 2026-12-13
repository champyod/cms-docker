//! The language registry behind compilation and evaluation, read from verify/data/languages.toml.
//! The table is generated from the Python language classes by verify/data/languages.sh and carries,
//! per language, the argv templates those classes build and one replay row per scenario the
//! generator ran them with; the tests reproduce every one of those rows.
//! A template is argv with placeholders: `{exe}` the executable filename, `{exe_q}` the same quoted
//! for a shell, `{main}` the main class, `{sources}` every source in order, `{args}` every argument,
//! `{src:N}`/`{base:N}`/`{stem:N}`/`{cap:N}` source N as given / its basename / that basename
//! without extension / capitalised, and `{packaged:fixed:suffix}` the packaged file list.
//! A `repeat = "rest"` step emits one command per source after the first, binding the bare tokens
//! `{src}` `{base}` `{stem}` `{cap}` to that source.

mod load;
mod table;
mod token;
#[cfg(test)]
mod tests;

use std::sync::OnceLock;

static TABLE: &str = include_str!("../../../../../verify/data/languages.toml");
static LOADED: OnceLock<Result<Registry, String>> = OnceLock::new();

/// The whole table, loaded once.
pub fn registry() -> Result<&'static Registry, &'static str> {
    let loaded = LOADED.get_or_init(|| load::load(TABLE).map_err(|error| format!("languages.toml {error}")));
    match loaded {
        Ok(registry) => Ok(registry),
        Err(message) => Err(message.as_str()),
    }
}

/// How often a step emits a command.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Repeat {
    /// One command, whatever the number of sources.
    Once,
    /// One command per source after the first.
    Rest,
}

#[derive(Clone, Debug)]
pub struct Step {
    pub repeat: Repeat,
    pub argv: Vec<String>,
    /// The argv used when `for_evaluation` is false, when the class drops a define.
    pub argv_no_eval: Option<Vec<String>>,
    /// The argv used when the first source filename is also the executable filename.
    pub argv_same_name: Option<Vec<String>>,
}

#[derive(Clone, Debug)]
pub struct Replay {
    pub id: String,
    pub for_evaluation: bool,
    pub sources: Vec<String>,
    pub executable: String,
    pub main: String,
    pub args: Vec<String>,
    pub compile: Vec<Vec<String>>,
    pub run: Vec<Vec<String>>,
}

#[derive(Clone, Debug)]
pub struct Language {
    pub key: String,
    pub module: String,
    pub class: String,
    pub name: String,
    pub base: String,
    pub source_extension: String,
    pub executable_extension: String,
    pub requires_multithreading: bool,
    pub source_extensions: Vec<String>,
    pub header_extensions: Vec<String>,
    pub object_extensions: Vec<String>,
    pub compile: Vec<Step>,
    pub run: Vec<Step>,
    pub replay: Vec<Replay>,
}

/// Something the Python class expresses that a table row cannot carry, named so it is not dropped.
#[derive(Clone, Debug)]
pub struct Residual {
    pub language: String,
    pub kind: String,
    pub note: String,
}

#[derive(Clone, Debug)]
pub struct Registry {
    pub registered: usize,
    pub class_files: usize,
    pub replay_rows: usize,
    pub languages: Vec<Language>,
    pub residuals: Vec<Residual>,
}

impl Registry {
    pub fn language(&self, key: &str) -> Option<&Language> {
        self.languages.iter().find(|language| language.key == key)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ExpandError {
    /// A template asked for a source the request does not carry.
    MissingSource(usize),
    /// A template asked for an argument the request does not carry.
    MissingArgument(usize),
    /// A template carries a placeholder this crate does not know.
    UnknownToken(String),
}

impl Language {
    /// The argv of every compilation command, the way the Python class builds them.
    pub fn compile_commands(
        &self,
        sources: &[String],
        executable: &str,
        for_evaluation: bool,
    ) -> Result<Vec<Vec<String>>, ExpandError> {
        commands_of(&self.compile, sources, executable, "", &[], for_evaluation)
    }

    /// The argv of every evaluation command, the way the Python class builds them.
    pub fn evaluation_commands(
        &self,
        executable: &str,
        main: &str,
        args: &[String],
    ) -> Result<Vec<Vec<String>>, ExpandError> {
        let no_sources: [String; 0] = [];
        commands_of(&self.run, &no_sources, executable, main, args, true)
    }
}

fn commands_of(
    steps: &[Step],
    sources: &[String],
    executable: &str,
    main: &str,
    args: &[String],
    for_evaluation: bool,
) -> Result<Vec<Vec<String>>, ExpandError> {
    let mut commands = Vec::new();
    for step in steps {
        let template = template_of(step, sources, executable, for_evaluation);
        let positions: Vec<usize> = match step.repeat {
            Repeat::Once => vec![0],
            Repeat::Rest => (1..sources.len()).collect(),
        };
        for position in positions {
            let context = token::Context {
                sources,
                executable,
                main,
                args,
                position,
            };
            commands.push(token::expand(template, &context)?);
        }
    }
    Ok(commands)
}

fn template_of<'a>(
    step: &'a Step,
    sources: &[String],
    executable: &str,
    for_evaluation: bool,
) -> &'a Vec<String> {
    let same_name = sources.first().map(String::as_str) == Some(executable);
    if same_name
        && let Some(variant) = &step.argv_same_name
    {
        return variant;
    }
    if !for_evaluation
        && let Some(variant) = &step.argv_no_eval
    {
        return variant;
    }
    &step.argv
}
