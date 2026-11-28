//! Exact parity tests for the ranking-projection identifier primitive.
//!
//! Oracle: `src/cms/service/ProxyService.py:59-72`, executed under Python 3 to
//! produce every pinned string below. Its docstring claims `A-Za-z0-9_.` but
//! the loop encodes underscore and period too; the loop is the specification.
//! In `a_b.c-d e` the literal `d` survives `-`'s `_2d`, so the real output is
//! `a_5fb_2ec_2dd_20e`, not the shortened `a_5fb_2ec_2d_20e`.

use cms_db::encode_ranking_id;
use std::collections::BTreeSet;

const PINNED: [(&str, &str); 16] = [
    ("", ""),
    ("Az09", "Az09"),
    ("a_b.c-d e", "a_5fb_2ec_2dd_20e"),
    ("é", "_e9"),
    ("ก", "_e01"),
    ("😀", "_1f600"),
    ("Aé_9", "A_e9_5f9"),
    ("a_5fb", "a_5f5fb"),
    ("a_b", "a_5fb"),
    ("\t", "_9"),
    ("\n", "_a"),
    ("\0", "_0"),
    ("a.b", "a_2eb"),
    ("٣", "_663"),
    ("Ａ", "_ff21"),
    ("中", "_4e2d"),
];

const CORPUS: &[&str] = &[
    "",
    "a",
    "A",
    "0",
    "9",
    "_",
    ".",
    "-",
    " ",
    "a_b",
    "a_5fb",
    "a5fb",
    "a.b",
    "a_2eb",
    "é",
    "_e9",
    "ก",
    "_e01",
    "😀",
    "_1f600",
    "Aé_9",
    "A_e9_5f9",
    "abc",
    "a_b.c-d e",
    "a_5fb_2ec_2d_20e",
    "٣",
    "_663",
    "Ａ",
    "_ff21",
    "中",
    "_4e2d",
    "\t",
    "\n",
    "\0",
    "a\tb",
    "a_9b",
];

#[test]
fn pinned_examples_match_the_python_source() {
    for (input, expected) in PINNED {
        assert_eq!(encode_ranking_id(input), expected, "input {input:?}");
    }
}

#[test]
fn output_uses_only_ascii_alphanumeric_and_underscore() {
    for input in CORPUS {
        for character in encode_ranking_id(input).chars() {
            assert!(
                character.is_ascii_alphanumeric() || character == '_',
                "unexpected character {character:?} from {input:?}"
            );
        }
    }
}

#[test]
fn distinct_inputs_have_distinct_encodings() {
    let mut seen = BTreeSet::new();
    for input in CORPUS {
        assert!(
            seen.insert(encode_ranking_id(input)),
            "collision for {input:?}"
        );
    }
    assert_eq!(seen.len(), CORPUS.len());
}

#[test]
fn non_ascii_alphanumerics_are_encoded_not_passed_through() {
    for (input, expected) in [
        ("é", "_e9"),
        ("ก", "_e01"),
        ("😀", "_1f600"),
        ("٣", "_663"),
        ("Ａ", "_ff21"),
        ("中", "_4e2d"),
    ] {
        let encoded = encode_ranking_id(input);
        assert_eq!(encoded, expected);
        assert!(!encoded.contains(input), "{input:?} passed through");
    }
}
