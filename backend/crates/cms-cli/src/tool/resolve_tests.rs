//! The unit tests for `cms_cli::tool::resolve`: the fixed text (the usage line and both halves of
//! the ERROR block) and the tool table, which are the parts that cannot depend on the box.

use super::*;

#[test]
fn the_usage_line_names_the_script_basename() {
    assert_eq!(usage_line(), "usage: __resolve_tool.sh <prisma|tsx>");
}

#[test]
fn the_tool_table_is_the_scripts_two_tools() {
    assert_eq!(PRISMA.bin, "prisma");
    assert_eq!(PRISMA.pkg, "prisma@6");
    assert_eq!(PRISMA.present, "prisma/schema.prisma");
    assert_eq!(TSX.bin, "tsx");
    assert_eq!(TSX.pkg, "tsx@4");
    assert_eq!(TSX.present, "prisma/seed-permissions.ts");
}

#[test]
fn the_error_block_lists_what_was_tried_and_the_container_fix_when_it_is_up() {
    let tried = vec!["container:/app: /app/node_modules/.bin/prisma".to_owned()];
    let text = report(&PRISMA, &tried, "cms-admin-panel-next", true);
    assert_eq!(
        text,
        "ERROR: no usable 'prisma' found for the migration path.\n  Tried, in order:\n    - container:/app: /app/node_modules/.bin/prisma\n  Most likely fix: rebuild the admin image so it ships the tool\n    (docker compose --profile core --profile admin up -d --build cms-admin-panel-next),\n    or pull a newer admin image tag.\n"
    );
}

#[test]
fn the_error_block_says_the_container_is_down_when_nothing_runs() {
    let text = report(&TSX, &[], "cms-admin-panel-next-b", false);
    assert_eq!(
        text,
        "ERROR: no usable 'tsx' found for the migration path.\n  Tried, in order:\n  The admin container is not running. Start the stack, or install the\n    panel dependencies on this host (cd admin-panel && bun install).\n"
    );
}

#[test]
fn a_found_candidate_prints_three_tab_separated_fields() {
    let found = Resolved::new("host", "admin-panel", "admin-panel/node_modules/.bin/tsx");
    assert_eq!(found.line(), "host\tadmin-panel\tadmin-panel/node_modules/.bin/tsx");
}
