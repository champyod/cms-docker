#!/usr/bin/env bash
# scripts/__tui/menus/__funnel.sh — public funnel menu: status panel plus
# setup/passwd/remove actions behind confirmation. Requires initialized engine.

_FUNNEL_TUI_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
_FUNNEL_REPO="$(cd -- "$_FUNNEL_TUI_DIR/../../.." && pwd -P)"
# shellcheck source=../__engine.sh
source "$_FUNNEL_TUI_DIR/__engine.sh"
# shellcheck source=../runners/__simple.sh
source "$_FUNNEL_TUI_DIR/runners/__simple.sh"

FUNNEL_MENU_MAX_LINES="${FUNNEL_MENU_MAX_LINES:-20}"

# Render `./cms funnel status` output inside a panel (capped tail).
funnel_menu::status() {
	local out rc=0 lines=()
	out="$(cd "$_FUNNEL_REPO" && ./cms funnel status 2>&1)" || rc=$?
	mapfile -t lines <<<"$(printf '%s' "${out:-<no output>}" | tail -n "$FUNNEL_MENU_MAX_LINES")"
	tui::panel "funnel status (exit $rc)" ${lines[@]+"${lines[@]}"}
	return 0
}

funnel_menu::passwd_flow() {
	local user uq script
	user="$(tui::gum input --placeholder 'basic-auth username' --prompt '> ')" || return 1
	if [[ -z "$user" ]]; then
		tui::panel "funnel passwd" "aborted: empty username"
		return 1
	fi
	printf -v script '%q' "$_FUNNEL_REPO/cms"
	printf -v uq '%q' "$user"
	simple::run "funnel passwd $user" "(cd \"$_FUNNEL_REPO\" && ./cms funnel passwd $uq)"
}

funnel_menu::show() {
	local script
	printf -v script '%q' "$_FUNNEL_REPO/cms"
	tui::header "Public Funnel Access"
	funnel_menu::status
	local act
	act="$(tui::choose "Funnel action" setup passwd remove back)" || return 0
	case "$act" in
		back) return 0 ;;
		setup|remove)
			simple::run "funnel $act" "(cd \"$_FUNNEL_REPO\" && ./cms funnel $act)" ;;
		passwd)
			funnel_menu::passwd_flow ;;
	esac
}
