//! The Sum score type's arithmetic, ported from src/cms/grading/scoretypes/Sum.py.
//! The parity test replays the captured corpus: any difference in a score, an outcome label or the
//! shape of a testcase entry fails the build.

pub mod group;
pub mod languages;
pub mod output_only;
pub mod stats;
#[cfg(test)]
mod testutil;
pub mod whitediff;

pub struct Evaluation {
    pub codename: String,
    pub outcome: f64,
}

pub struct SumResult {
    pub score: f64,
    pub public_score: f64,
    pub outcomes: Vec<String>,
    pub public_shapes: Vec<String>,
    pub testcase_count: usize,
}

fn public_outcome(outcome: f64, parameters: f64) -> String {
    if outcome <= 0.0 {
        "Not correct".to_owned()
    } else if outcome >= parameters {
        "Correct".to_owned()
    } else {
        "Partially correct".to_owned()
    }
}

/// Scores a submission the way the Python type does: every testcase contributes
/// `outcome * parameters`, the public subtotal counts only the public ones, and the codenames
/// are visited in sorted order — the Python code sorts them and the order decides the labels.
pub fn sum_score(
    parameters: f64,
    public: &[(String, bool)],
    evaluations: &[Evaluation],
    evaluated: bool,
) -> SumResult {
    if !evaluated {
        return SumResult {
            score: 0.0,
            public_score: 0.0,
            outcomes: Vec::new(),
            public_shapes: Vec::new(),
            testcase_count: 0,
        };
    }
    let mut indices: Vec<&(String, bool)> = public.iter().collect();
    indices.sort_by(|left, right| left.0.cmp(&right.0));
    let mut score = 0.0;
    let mut public_score = 0.0;
    let mut outcomes = Vec::new();
    let mut shapes = Vec::new();
    for (codename, is_public) in indices {
        let evaluation = evaluations
            .iter()
            .find(|candidate| &candidate.codename == codename);
        let outcome = evaluation.map(|found| found.outcome).unwrap_or(0.0);
        let this_score = outcome * parameters;
        outcomes.push(public_outcome(this_score, parameters));
        score += this_score;
        if *is_public {
            public_score += this_score;
            shapes.push("idx,memory,outcome,text,time".to_owned());
        } else {
            shapes.push("idx".to_owned());
        }
    }
    let testcase_count = outcomes.len();
    SumResult {
        score,
        public_score,
        public_shapes: {
            let mut sorted = shapes;
            sorted.sort();
            sorted
        },
        outcomes,
        testcase_count,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn corpus() -> Value {
        serde_json::from_str(include_str!("../../../../verify/data/score-corpus.json")).unwrap()
    }

    #[test]
    fn reproduces_every_captured_case() {
        let cases = corpus();
        for case in cases.as_array().unwrap() {
            let parameters = case["parameters"].as_f64().unwrap();
            let evaluated = case["input_evaluated"].as_bool().unwrap();
            let public: Vec<(String, bool)> = case["input_public"]
                .as_array()
                .unwrap()
                .iter()
                .map(|row| {
                    (
                        row[0].as_str().unwrap().to_owned(),
                        row[1].as_bool().unwrap(),
                    )
                })
                .collect();
            let evaluations: Vec<Evaluation> = case["input_evaluations"]
                .as_array()
                .unwrap()
                .iter()
                .map(|row| Evaluation {
                    codename: row[0].as_str().unwrap().to_owned(),
                    outcome: row[1].as_f64().unwrap(),
                })
                .collect();
            let got = sum_score(parameters, &public, &evaluations, evaluated);
            assert_eq!(got.score, case["score"].as_f64().unwrap(), "score differs");
            assert_eq!(
                got.public_score,
                case["public_score"].as_f64().unwrap(),
                "public score differs"
            );
            let want_outcomes: Vec<String> = case["outcomes"]
                .as_array()
                .unwrap()
                .iter()
                .map(|value| value.as_str().unwrap().to_owned())
                .collect();
            assert_eq!(got.outcomes, want_outcomes, "outcome labels differ");
            let want_shapes: Vec<String> = case["public_shapes"]
                .as_array()
                .unwrap()
                .iter()
                .map(|value| value.as_str().unwrap().to_owned())
                .collect();
            assert_eq!(got.public_shapes, want_shapes, "public shapes differ");
            assert_eq!(
                got.testcase_count,
                case["testcase_count"].as_u64().unwrap() as usize,
                "testcase count differs"
            );
        }
    }
}
