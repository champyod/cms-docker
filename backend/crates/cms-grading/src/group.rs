//! The three group score types, ported from GroupMin.py, GroupMul.py and GroupThreshold.py.
//! Two rules came from the corpus rather than from reading: a subtask's score is rounded to the
//! submission's score precision while the total is the sum of unrounded scores, and the public
//! subtotal is earned only by a subtask whose testcases are all public.

#[derive(Clone, Copy)]
pub enum GroupKind {
    Min,
    Mul,
    Threshold,
}

pub struct GroupParameter {
    pub max_score: f64,
    pub testcase_count: usize,
    pub threshold: Option<f64>,
}

pub struct GroupResult {
    pub score: f64,
    pub public_score: f64,
    pub fractions: Vec<f64>,
    pub subtask_scores: Vec<f64>,
    pub max_scores: Vec<f64>,
    pub public_subtask_idx: Vec<usize>,
}

fn round_to(value: f64, precision: usize) -> f64 {
    format!("{value:.*}", precision).parse().unwrap_or(value)
}

fn codename_key(codename: &str) -> (u64, String) {
    match codename.parse::<u64>() {
        Ok(number) => (number, String::new()),
        Err(_) => (u64::MAX, codename.to_owned()),
    }
}

fn reduce(kind: &GroupKind, outcomes: &[f64], parameter: &GroupParameter) -> f64 {
    match kind {
        GroupKind::Min => outcomes.iter().copied().fold(f64::INFINITY, f64::min),
        GroupKind::Mul => outcomes.iter().copied().product(),
        GroupKind::Threshold => {
            let threshold = parameter.threshold.unwrap_or(1.0);
            if outcomes.iter().all(|value| *value > 0.0 && *value <= threshold) {
                1.0
            } else {
                0.0
            }
        }
    }
}

pub fn group_score(
    kind: GroupKind,
    parameters: &[GroupParameter],
    public: &[(String, bool)],
    outcomes: &[(String, f64)],
    precision: usize,
) -> GroupResult {
    let mut ordered: Vec<&(String, bool)> = public.iter().collect();
    ordered.sort_by_key(|entry| codename_key(&entry.0));
    let mut result = GroupResult {
        score: 0.0,
        public_score: 0.0,
        fractions: Vec::new(),
        subtask_scores: Vec::new(),
        max_scores: Vec::new(),
        public_subtask_idx: Vec::new(),
    };
    let mut cursor = 0;
    for (index, parameter) in parameters.iter().enumerate() {
        let end = (cursor + parameter.testcase_count).min(ordered.len());
        let targets = &ordered[cursor..end];
        cursor = end;
        let all_public = targets.iter().all(|entry| entry.1);
        let values: Vec<f64> = targets
            .iter()
            .map(|entry| {
                outcomes
                    .iter()
                    .find(|(codename, _)| codename == &entry.0)
                    .map(|(_, outcome)| *outcome)
                    .unwrap_or(0.0)
            })
            .collect();
        let fraction = reduce(&kind, &values, parameter);
        let raw_score = parameter.max_score * fraction;
        let subtask_score = round_to(raw_score, precision);
        result.score += raw_score;
        result.fractions.push(fraction);
        result.subtask_scores.push(subtask_score);
        result.max_scores.push(parameter.max_score);
        if all_public {
            result.public_score += subtask_score;
        }
        result.public_subtask_idx.push(index);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn corpus() -> Value {
        serde_json::from_str(include_str!(
            "../../../../verify/data/score-group-corpus.json"
        ))
        .unwrap()
    }

    fn kind_for(name: &str) -> GroupKind {
        match name {
            "GroupMin" => GroupKind::Min,
            "GroupMul" => GroupKind::Mul,
            "GroupThreshold" => GroupKind::Threshold,
            other => panic!("unknown type {other}"),
        }
    }

    fn parameters_of(case: &Value) -> Vec<GroupParameter> {
        case["parameters"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| GroupParameter {
                max_score: row[0].as_f64().unwrap(),
                testcase_count: row[1].as_u64().unwrap() as usize,
                threshold: row.get(2).and_then(|value| value.as_f64()),
            })
            .collect()
    }

    fn floats(value: &Value) -> Vec<f64> {
        value
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry.as_f64().unwrap())
            .collect()
    }

    #[test]
    fn reproduces_every_captured_group_case() {
        let cases = corpus();
        for (name, group) in cases.as_object().unwrap() {
            let kind = kind_for(name);
            for case in group.as_array().unwrap() {
                let parameters = parameters_of(case);
                let precision = case["score_precision"].as_u64().unwrap_or(1) as usize;
                let public: Vec<(String, bool)> = case["input_public"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|row| (row[0].as_str().unwrap().to_owned(), row[1].as_bool().unwrap()))
                    .collect();
                let outcomes: Vec<(String, f64)> = case["input_evaluations"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|row| (row[0].as_str().unwrap().to_owned(), row[1].as_f64().unwrap()))
                    .collect();
                let got = group_score(kind, &parameters, &public, &outcomes, precision);
                assert_eq!(got.score, case["score"].as_f64().unwrap(), "{name} score");
                assert_eq!(
                    got.public_score,
                    case["public_score"].as_f64().unwrap(),
                    "{name} public score"
                );
                assert_eq!(got.fractions, floats(&case["fractions"]), "{name} fractions");
                assert_eq!(
                    got.subtask_scores,
                    floats(&case["subtask_scores"]),
                    "{name} subtask scores"
                );
                assert_eq!(
                    got.max_scores,
                    floats(&case["max_scores"]),
                    "{name} max scores"
                );
                let want_idx: Vec<usize> = case["public_subtask_idx"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|value| value.as_u64().unwrap() as usize)
                    .collect();
                assert_eq!(got.public_subtask_idx, want_idx, "{name} subtask idx");
            }
        }
    }
}
