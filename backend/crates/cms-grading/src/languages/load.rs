//! Binds the generated table to the model. Every key it meets must belong to the table it is under,
//! so a column the generator starts writing without the reader noticing is a load error.

use super::table;
use super::{Language, Registry, Repeat, Replay, Residual, Step};

#[derive(Clone, Copy, Default)]
enum Focus {
    #[default]
    None,
    Meta,
    Language,
    Compile,
    Run,
    Replay,
    Residual,
}

#[derive(Default)]
struct Builder {
    registered: usize,
    class_files: usize,
    replay_rows: usize,
    languages: Vec<Language>,
    residuals: Vec<Residual>,
    focus: Focus,
}

pub fn load(text: &str) -> Result<Registry, String> {
    let mut builder = Builder::default();
    for (number, raw) in text.lines().enumerate() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let at = format!("line {}", number + 1);
        if let Some(header) = line.strip_prefix("[[").and_then(|rest| rest.strip_suffix("]]")) {
            builder.open(&at, header)?;
        } else if let Some(header) = line.strip_prefix('[').and_then(|rest| rest.strip_suffix(']')) {
            builder.single(&at, header)?;
        } else {
            let (key, value) = line
                .split_once('=')
                .ok_or_else(|| format!("{at}: expected key = value, got {line}"))?;
            builder.assign(&at, key.trim(), value.trim())?;
        }
    }
    Ok(Registry {
        registered: builder.registered,
        class_files: builder.class_files,
        replay_rows: builder.replay_rows,
        languages: builder.languages,
        residuals: builder.residuals,
    })
}

fn empty_language() -> Language {
    Language {
        key: String::new(),
        module: String::new(),
        class: String::new(),
        name: String::new(),
        base: String::new(),
        source_extension: String::new(),
        executable_extension: String::new(),
        requires_multithreading: false,
        source_extensions: Vec::new(),
        header_extensions: Vec::new(),
        object_extensions: Vec::new(),
        compile: Vec::new(),
        run: Vec::new(),
        replay: Vec::new(),
    }
}

fn empty_step() -> Step {
    Step { repeat: Repeat::Once, argv: Vec::new(), argv_no_eval: None, argv_same_name: None }
}

fn empty_replay() -> Replay {
    Replay {
        id: String::new(),
        for_evaluation: true,
        sources: Vec::new(),
        executable: String::new(),
        main: String::new(),
        args: Vec::new(),
        compile: Vec::new(),
        run: Vec::new(),
    }
}

impl Builder {
    fn open(&mut self, at: &str, header: &str) -> Result<(), String> {
        match header {
            "language" => {
                self.languages.push(empty_language());
                self.focus = Focus::Language;
            }
            "language.compile" => {
                self.language_mut(at)?.compile.push(empty_step());
                self.focus = Focus::Compile;
            }
            "language.run" => {
                self.language_mut(at)?.run.push(empty_step());
                self.focus = Focus::Run;
            }
            "language.replay" => {
                self.language_mut(at)?.replay.push(empty_replay());
                self.focus = Focus::Replay;
            }
            "residual" => {
                self.residuals.push(Residual {
                    language: String::new(),
                    kind: String::new(),
                    note: String::new(),
                });
                self.focus = Focus::Residual;
            }
            other => return Err(format!("{at}: unknown table {other}")),
        }
        Ok(())
    }

    fn single(&mut self, at: &str, header: &str) -> Result<(), String> {
        match header {
            "meta" => {
                self.focus = Focus::Meta;
                Ok(())
            }
            other => Err(format!("{at}: unknown table {other}")),
        }
    }

    fn language_mut(&mut self, at: &str) -> Result<&mut Language, String> {
        self.languages
            .last_mut()
            .ok_or_else(|| format!("{at}: a language row must come first"))
    }

    fn assign(&mut self, at: &str, key: &str, value: &str) -> Result<(), String> {
        match self.focus {
            Focus::None => Err(format!("{at}: {key} is outside a table")),
            Focus::Meta => self.assign_meta(at, key, value),
            Focus::Language => self.assign_language(at, key, value),
            Focus::Compile => self.assign_step(at, key, value, true),
            Focus::Run => self.assign_step(at, key, value, false),
            Focus::Replay => self.assign_replay(at, key, value),
            Focus::Residual => self.assign_residual(at, key, value),
        }
    }

    fn assign_meta(&mut self, at: &str, key: &str, value: &str) -> Result<(), String> {
        match key {
            "registered" => self.registered = table::count(value).map_err(|error| format!("{at}: {error}"))?,
            "class_files" => self.class_files = table::count(value).map_err(|error| format!("{at}: {error}"))?,
            "replay_rows" => self.replay_rows = table::count(value).map_err(|error| format!("{at}: {error}"))?,
            "generated_by" | "registry" => {}
            other => return Err(format!("{at}: unknown meta key {other}")),
        }
        Ok(())
    }

    fn assign_language(&mut self, at: &str, key: &str, value: &str) -> Result<(), String> {
        let language = self.language_mut(at)?;
        let text = || table::text(value).map_err(|error| format!("{at}: {error}"));
        match key {
            "key" => language.key = text()?,
            "module" => language.module = text()?,
            "class" => language.class = text()?,
            "name" => language.name = text()?,
            "base" => language.base = text()?,
            "source_extension" => language.source_extension = text()?,
            "executable_extension" => language.executable_extension = text()?,
            "requires_multithreading" => {
                language.requires_multithreading = table::boolean(value).map_err(|error| format!("{at}: {error}"))?
            }
            "source_extensions" => language.source_extensions = table::texts(value).map_err(|error| format!("{at}: {error}"))?,
            "header_extensions" => language.header_extensions = table::texts(value).map_err(|error| format!("{at}: {error}"))?,
            "object_extensions" => language.object_extensions = table::texts(value).map_err(|error| format!("{at}: {error}"))?,
            other => return Err(format!("{at}: unknown language key {other}")),
        }
        Ok(())
    }

    fn assign_step(&mut self, at: &str, key: &str, value: &str, compile: bool) -> Result<(), String> {
        let language = self.language_mut(at)?;
        let steps = if compile { &mut language.compile } else { &mut language.run };
        let step = steps.last_mut().ok_or_else(|| format!("{at}: a step row must come first"))?;
        let texts = || table::texts(value).map_err(|error| format!("{at}: {error}"));
        match key {
            "repeat" => step.repeat = repeat_of(at, value)?,
            "argv" => step.argv = texts()?,
            "argv_no_eval" => step.argv_no_eval = Some(texts()?),
            "argv_same_name" => step.argv_same_name = Some(texts()?),
            other => return Err(format!("{at}: unknown step key {other}")),
        }
        Ok(())
    }

    fn assign_replay(&mut self, at: &str, key: &str, value: &str) -> Result<(), String> {
        let language = self.language_mut(at)?;
        let replay = language.replay.last_mut().ok_or_else(|| format!("{at}: a replay row must come first"))?;
        let text = || table::text(value).map_err(|error| format!("{at}: {error}"));
        match key {
            "id" => replay.id = text()?,
            "for_evaluation" => replay.for_evaluation = table::boolean(value).map_err(|error| format!("{at}: {error}"))?,
            "sources" => replay.sources = table::texts(value).map_err(|error| format!("{at}: {error}"))?,
            "executable" => replay.executable = text()?,
            "main" => replay.main = text()?,
            "args" => replay.args = table::texts(value).map_err(|error| format!("{at}: {error}"))?,
            "compile" => replay.compile = table::command_lists(value).map_err(|error| format!("{at}: {error}"))?,
            "run" => replay.run = table::command_lists(value).map_err(|error| format!("{at}: {error}"))?,
            other => return Err(format!("{at}: unknown replay key {other}")),
        }
        Ok(())
    }

    fn assign_residual(&mut self, at: &str, key: &str, value: &str) -> Result<(), String> {
        let residual = self
            .residuals
            .last_mut()
            .ok_or_else(|| format!("{at}: a residual row must come first"))?;
        let text = table::text(value).map_err(|error| format!("{at}: {error}"))?;
        match key {
            "language" => residual.language = text,
            "kind" => residual.kind = text,
            "note" => residual.note = text,
            other => return Err(format!("{at}: unknown residual key {other}")),
        }
        Ok(())
    }
}

fn repeat_of(at: &str, value: &str) -> Result<Repeat, String> {
    match table::text(value).map_err(|error| format!("{at}: {error}"))?.as_str() {
        "once" => Ok(Repeat::Once),
        "rest" => Ok(Repeat::Rest),
        other => Err(format!("{at}: unknown repeat {other}")),
    }
}
