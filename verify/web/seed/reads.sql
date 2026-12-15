-- Fixed timestamps so the captured answer is reproducible; created_at defaults to now otherwise.
INSERT INTO contestant_groups (id, name, description, created_at)
  VALUES (1, 'Beginners', 'first timers', '2026-01-02 03:04:05');
INSERT INTO users (id, username, first_name, last_name, email, timezone, preferred_languages, status, password)
  VALUES (1, 'ada', 'Ada', 'Lovelace', 'ada@example.org', 'UTC', '{en}', 'enabled', 'unused');
INSERT INTO contestant_group_memberships (group_id, user_id) VALUES (1, 1);
INSERT INTO contests (
 id, name, description, allowed_localizations, languages,
 submissions_download_allowed, allow_questions, allow_user_tests,
 allow_unofficial_submission_before_analysis_mode, block_hidden_participations,
 allow_password_authentication, allow_registration, ip_restriction, ip_autologin,
 token_mode, token_min_interval, token_gen_initial, token_gen_number, token_gen_interval,
 start, stop, analysis_enabled, analysis_start, analysis_stop,
 evaluation_throttle_delay_s, evaluation_throttle_window_s, evaluation_throttle_max,
 evaluation_final_open, queue_fairness_penalty_seconds, score_precision, is_active
) VALUES (
 1, 'demo', 'demo contest', '{en}', '{en}',
 true, true, true, false, false, true, true, false, false,
 'disabled', '0 seconds', 0, 0, '1 second',
 '2026-01-02 03:04:05', '2026-01-02 04:04:05', false, '2026-01-02 05:04:05', '2026-01-02 06:04:05',
 0, 0, 0, false, 0, 2, true
);
INSERT INTO teams (id, code, name, registerable) VALUES (1, 'alpha', 'Alpha', true);
