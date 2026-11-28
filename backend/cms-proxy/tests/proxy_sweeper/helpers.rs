//! Literal task snapshots and row sets written from `ProxyService.py`.

use cms_proxy::ContestTaskSnapshot;
use serde_json::json;

use crate::fixtures;

/// The task part of the contest snapshot the local oracle describes.
pub fn task_snapshot(contest_id: i32, contest_key: &str) -> ContestTaskSnapshot {
    let full = fixtures::snapshot(contest_id, contest_key);
    ContestTaskSnapshot {
        contest_key: full.contest_key,
        tasks: full.tasks,
        task_problems: full.task_problems,
    }
}

/// The same snapshot with one extra task, as an import or panel edit would leave it.
pub fn with_added_task(mut snapshot: ContestTaskSnapshot, contest_id: i32) -> ContestTaskSnapshot {
    snapshot.tasks.insert(
        "echo".to_owned(),
        json!({
            "short_name": "Echo", "name": "Echo", "contest": snapshot.contest_key.clone(),
            "contest_id": contest_id, "order": 2, "max_score": 10.0,
            "extra_headers": [], "score_precision": 3, "score_mode": "max",
        }),
    );
    snapshot
}
