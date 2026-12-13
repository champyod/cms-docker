//! The OutputOnly task type's decision path, ported from src/cms/grading/tasktypes/OutputOnly.py.
//! A submission that did not write its output file scores 0.0 with a fixed text; one that did is
//! compared by the white diff, or by a checker when the task asks for a comparator.

use crate::whitediff::white_diff;

pub const FILE_NOT_SUBMITTED: &str = "File not submitted";
pub const OUTPUT_EVAL_DIFF: &str = "diff";
pub const OUTPUT_EVAL_CHECKER: &str = "comparator";

#[derive(Debug)]
pub enum TaskTypeError {
    UnknownOutputEvaluation(String),
    CheckerNeedsSandbox,
}

#[derive(Debug)]
pub struct OutputOnly {
    uses_checker: bool,
}

pub struct OutputOnlyResult {
    pub success: bool,
    pub outcome: Option<String>,
    pub text: Option<Vec<String>>,
    pub admin_text: Option<String>,
    pub plus_empty: bool,
}

impl OutputOnly {
    pub fn new(parameters: &[String]) -> Result<Self, TaskTypeError> {
        match parameters.first().map(String::as_str) {
            Some(OUTPUT_EVAL_DIFF) => Ok(Self { uses_checker: false }),
            Some(OUTPUT_EVAL_CHECKER) => Ok(Self { uses_checker: true }),
            Some(other) => Err(TaskTypeError::UnknownOutputEvaluation(other.to_owned())),
            None => Err(TaskTypeError::UnknownOutputEvaluation(String::new())),
        }
    }

    pub fn user_output_filename(testcase_codename: &str) -> String {
        format!("output_{testcase_codename}.txt")
    }

    /// Evaluates one testcase: `user_output` is None when the submission did not write the file.
    pub fn evaluate(
        &self,
        user_output: Option<&[u8]>,
        correct_output: &[u8],
    ) -> Result<OutputOnlyResult, TaskTypeError> {
        let Some(user_output) = user_output else {
            return Ok(OutputOnlyResult {
                success: true,
                outcome: Some("0.0".to_owned()),
                text: Some(vec![FILE_NOT_SUBMITTED.to_owned()]),
                admin_text: None,
                plus_empty: true,
            });
        };
        if self.uses_checker {
            return Err(TaskTypeError::CheckerNeedsSandbox);
        }
        let (outcome, text, admin_text) = white_diff(user_output, correct_output);
        Ok(OutputOnlyResult {
            success: true,
            outcome: Some(format!("{outcome}")),
            text: Some(text),
            admin_text,
            plus_empty: true,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn corpus() -> Value {
        serde_json::from_str(include_str!("../../../../verify/data/whitediff-corpus.json")).unwrap()
    }

    #[test]
    fn replays_the_captured_outputonly_cases() {
        let corpus = corpus();
        let mut cases = 0;
        for case in corpus["outputonly"].as_array().unwrap() {
            let testcase = case["testcase"].as_str().unwrap();
            let filename = OutputOnly::user_output_filename(testcase);
            let submitted = case["files"]
                .as_array()
                .unwrap()
                .iter()
                .any(|file| file.as_str() == Some(filename.as_str()));
            let task_type = OutputOnly::new(&[OUTPUT_EVAL_DIFF.to_owned()]).unwrap();
            let result = task_type.evaluate(None, b"").unwrap();
            let name = case["name"].as_str().unwrap();
            assert!(!submitted, "{name} does not submit the expected file");
            assert_eq!(result.success, case["success"].as_bool().unwrap(), "{name}");
            assert_eq!(
                result.outcome.as_deref(),
                case["outcome"].as_str(),
                "outcome of {name}"
            );
            let text: Vec<String> = case["text"]
                .as_array()
                .unwrap()
                .iter()
                .map(|entry| entry.as_str().unwrap().to_owned())
                .collect();
            assert_eq!(result.text.as_ref(), Some(&text), "text of {name}");
            assert!(result.plus_empty, "plus of {name}");
            cases += 1;
        }
        assert_eq!(cases, 2, "every captured outputonly case runs");
    }

    #[test]
    fn an_unknown_output_evaluation_is_refused() {
        let error = OutputOnly::new(&["sideways".to_owned()]).unwrap_err();
        assert!(matches!(error, TaskTypeError::UnknownOutputEvaluation(_)));
    }
}
