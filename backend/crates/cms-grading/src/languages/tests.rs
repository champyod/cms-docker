//! The table's own replay: every scenario the generator ran the Python classes with is reproduced
//! here from the stored templates, so a template that drifts from the class fails the build.

use super::{registry, ExpandError, Repeat};

fn table() -> &'static super::Registry {
    registry().expect("languages.toml loads")
}

fn language(key: &str) -> &'static super::Language {
    table().language(key).expect("the language is registered")
}

#[test]
fn registry_agrees_with_its_own_counts() {
    let registry = table();
    assert_eq!(registry.languages.len(), registry.registered, "registered count");
    let rows: usize = registry.languages.iter().map(|language| language.replay.len()).sum();
    assert_eq!(rows, registry.replay_rows, "replay row count");
    assert_eq!(registry.class_files, registry.registered, "one class per language");
}

#[test]
fn every_replay_row_is_reproduced() {
    for language in &table().languages {
        for row in &language.replay {
            let compile = language
                .compile_commands(&row.sources, &row.executable, row.for_evaluation)
                .expect("the compilation template resolves");
            assert_eq!(compile, row.compile, "{} compiles as {:?}", language.key, row.id);
            let run = language
                .evaluation_commands(&row.executable, &row.main, &row.args)
                .expect("the evaluation template resolves");
            assert_eq!(run, row.run, "{} runs as {:?}", language.key, row.id);
        }
    }
}

#[test]
fn every_language_carries_both_command_lists() {
    for language in &table().languages {
        assert!(!language.compile.is_empty(), "{} has no compilation step", language.key);
        assert!(!language.run.is_empty(), "{} has no evaluation step", language.key);
        assert!(!language.source_extensions.is_empty(), "{} has no source extension", language.key);
        assert_eq!(language.name, language.key, "{} is named differently in the class", language.key);
        assert!(
            language.base == "Language" || language.base == "CompiledLanguage",
            "{} derives from {}",
            language.key,
            language.base
        );
    }
}

#[test]
fn keys_are_unique() {
    let mut keys: Vec<&str> = table().languages.iter().map(|language| language.key.as_str()).collect();
    keys.sort_unstable();
    let mut unique = keys.clone();
    unique.dedup();
    assert_eq!(keys, unique, "a key repeats");
}

#[test]
fn every_residual_names_a_registered_language() {
    for residual in &table().residuals {
        assert!(
            table().language(&residual.language).is_some(),
            "{} names an unknown language",
            residual.kind
        );
        assert!(!residual.note.is_empty(), "{} carries no note", residual.kind);
    }
}

#[test]
fn a_rest_step_extends_past_the_replayed_sources() {
    let haskell = language("Haskell / ghc");
    assert_eq!(haskell.compile[0].repeat, Repeat::Rest, "the symlink step repeats");
    let sources: Vec<String> = ["s/a.hs", "s/b.hs", "s/c.hs", "s/d.hs"]
        .iter()
        .map(|source| (*source).to_owned())
        .collect();
    let commands = haskell.compile_commands(&sources, "prog", true).expect("four sources resolve");
    assert_eq!(commands.len(), 4, "three symlinks and one compile");
    assert_eq!(commands[0], vec!["/bin/ln", "-s", "b.hs", "s/B.hs"]);
    assert_eq!(commands[2], vec!["/bin/ln", "-s", "d.hs", "s/D.hs"]);
    assert_eq!(commands[3][0], "/usr/bin/ghc");
}

#[test]
fn the_jar_name_is_quoted_for_the_shell() {
    let java = language("Java / JDK");
    let sources = vec!["Main.java".to_owned()];
    let commands = java.compile_commands(&sources, "a b.jar", true).expect("compiles");
    assert_eq!(commands[1], vec!["/bin/sh", "-c", "jar cf 'a b.jar' *.class"]);
}

#[test]
fn a_template_that_asks_for_a_missing_source_is_an_error() {
    let haskell = language("Haskell / ghc");
    let empty: Vec<String> = Vec::new();
    assert_eq!(
        haskell.compile_commands(&empty, "prog", true),
        Err(ExpandError::MissingSource(0))
    );
}

#[test]
fn the_table_is_the_frozen_reference() {
    use sha2::{Digest, Sha256};
    const DIGEST: &str = "281076c64dc4c26b2c19798fe109358b194055503f0905453d875d5d67dfe640";
    let digest = Sha256::digest(super::TABLE.as_bytes());
    let hex: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    assert_eq!(hex, DIGEST, "languages.toml is the reference now; a deliberate change pins this digest");
}
