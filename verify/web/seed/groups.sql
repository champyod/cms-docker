INSERT INTO contestant_groups (id, name, description) VALUES (1, 'Beginners', 'first timers');
INSERT INTO users (id, username, first_name, last_name, email, timezone, preferred_languages, status, password)
  VALUES (1, 'ada', 'Ada', 'Lovelace', 'ada@example.org', 'UTC', '{en}', 'enabled', 'unused');
INSERT INTO contestant_group_memberships (group_id, user_id) VALUES (1, 1);
