-- Fixed timestamps so the captured answer is reproducible; created_at defaults to now otherwise.
INSERT INTO contestant_groups (id, name, description, created_at)
  VALUES (1, 'Beginners', 'first timers', '2026-01-02 03:04:05');
INSERT INTO users (id, username, first_name, last_name, email, timezone, preferred_languages, status, password)
  VALUES (1, 'ada', 'Ada', 'Lovelace', 'ada@example.org', 'UTC', '{en}', 'enabled', 'unused');
INSERT INTO contestant_group_memberships (group_id, user_id) VALUES (1, 1);
