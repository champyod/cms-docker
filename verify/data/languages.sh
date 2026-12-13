#!/usr/bin/env bash
# R.3.5 language registry: every language registered in src/setup.py, with the extensions and the
# argv its class builds for compilation and for evaluation.
# The templates are read by running the class, never by reading it, and each row is replayed here
# against that same class before the table is written; --check fails when the tree and the committed
# table disagree.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly OUT="$HERE/languages.toml"

fail() {
  echo "languages: $1" >&2
  exit 2
}

reason() {
  local name='[[language]]'
  grep -cF "$name" "$1"
}

generate() {
  python3 - "$ROOT" <<'LANGUAGES_PY'
"""Read the language classes registered in src/setup.py, replay their commands and print the table."""
import importlib.util
import os
import re
import sys
import types
from shlex import quote as shell_quote

ROOT = os.path.abspath(sys.argv[1])
LANG_DIR = os.path.join(ROOT, "src", "cms", "grading", "languages")
LANG_BASE = os.path.join(ROOT, "src", "cms", "grading", "language.py")
SETUP = os.path.join(ROOT, "src", "setup.py")
PROBLEMS = []


def problem(message):
    PROBLEMS.append(message)


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def install_packages():
    for name in ("cms", "cms.grading"):
        package = types.ModuleType(name)
        package.__path__ = []
        sys.modules[name] = package
    languages = types.ModuleType("cms.grading.languages")
    languages.__path__ = [LANG_DIR]
    sys.modules["cms.grading.languages"] = languages
    base = load_module("cms.grading.language", LANG_BASE)
    sys.modules["cms.grading"].Language = base.Language
    sys.modules["cms.grading"].CompiledLanguage = base.CompiledLanguage
    return base


def registry():
    with open(SETUP, encoding="utf-8") as handle:
        text = handle.read()
    marker = '"cms.grading.languages": ['
    if marker not in text:
        problem("src/setup.py has no cms.grading.languages entry")
        return []
    return re.findall(r'"([^"=]+)=([\w.]+):(\w+)"', text.split(marker, 1)[1].split("]", 1)[0])


def class_files():
    return sorted(
        name[: -len(".py")]
        for name in os.listdir(LANG_DIR)
        if name.endswith(".py") and name != "__init__.py"
    )


def stem_of(source):
    return os.path.splitext(os.path.basename(source))[0]


def cap_of(source):
    base = os.path.basename(source)
    return os.path.join(os.path.dirname(source), base[:1].upper() + base[1:])


def token_form(element, state_row):
    """Replace every value the scenario supplied by the token that stands for it."""
    sources, args = state_row["sources"], state_row["args"]
    quoted = shell_quote(state_row["executable"])
    exact = []
    if quoted != state_row["executable"]:
        exact.append((quoted, "{exe_q}"))
    exact.append((state_row["executable"], "{exe}"))
    exact.append((state_row["main"], "{main}"))
    exact.extend((argument, "{arg:%d}" % index) for index, argument in enumerate(args))
    exact.extend((source, "{src:%d}" % index) for index, source in enumerate(sources))
    exact.extend((cap_of(source), "{cap:%d}" % index) for index, source in enumerate(sources))
    exact.extend((os.path.basename(source), "{base:%d}" % index) for index, source in enumerate(sources))
    for search, token in exact:
        if element == search:
            return token
    embedded = exact[: len(exact) - 3 * len(sources)]
    for search, token in sorted(embedded, key=lambda pair: len(pair[0]), reverse=True):
        element = element.replace(search, token)
    for index, source in enumerate(sources):
        stem = stem_of(source)
        if element.startswith(stem + "."):
            element = "{stem:%d}" % index + element[len(stem) :]
    return element


def packaged_run(elements, sources):
    """Return (fixed, suffix) when the tail is one fixed name plus a stem per later source."""
    tail = len(sources) - 1
    if tail < 1 or len(elements) < tail + 1:
        return None
    fixed = elements[-tail - 1]
    if ":" in fixed or "{" in fixed:
        return None
    suffix = None
    for position in range(1, len(sources)):
        prefix = "{stem:%d}" % position
        element = elements[-tail - 1 + position]
        if not element.startswith(prefix):
            return None
        rest = element[len(prefix) :]
        if suffix is None:
            suffix = rest
        elif rest != suffix:
            return None
    if not suffix or ":" in suffix:
        return None
    return fixed, suffix


def collapse(elements, state_row, packaged):
    sources, args = state_row["sources"], state_row["args"]
    out, index = [], 0
    while index < len(elements):
        if args and elements[index : index + len(args)] == ["{arg:%d}" % n for n in range(len(args))]:
            out.append("{args}")
            index += len(args)
            continue
        if sources and elements[index : index + len(sources)] == ["{src:%d}" % n for n in range(len(sources))]:
            out.append("{sources}")
            index += len(sources)
            continue
        if packaged and index == len(elements) - len(sources):
            out.append("{packaged:%s:%s}" % packaged)
            break
        out.append(elements[index])
        index += 1
    return out


def tokenize(commands, state_row):
    template = []
    for command in commands:
        span = [token_form(element, state_row) for element in command]
        template.append(collapse(span, state_row, packaged_run(span, state_row["sources"])))
    return template


def loop_form(argv):
    return [
        re.sub(r"\{(src|base|stem|cap):[1-9][0-9]*\}", lambda found: "{" + found.group(1) + "}", element)
        for element in argv
    ]


def indices_in(argv):
    return [
        int(found.group(1))
        for element in argv
        for found in re.finditer(r"\{(?:src|base|stem|cap):([0-9]+)\}", element)
    ]


def highest_index(argv):
    return max(indices_in(argv), default=0)


def derive_steps(template, label):
    steps, index = [], 0
    while index < len(template):
        argv = template[index]
        if highest_index(argv) == 0:
            steps.append({"repeat": "once", "argv": argv})
            index += 1
            continue
        if highest_index(argv) != 1:
            problem("%s: repeated command does not start at source 1" % label)
        form, consumed = loop_form(argv), 1
        while (
            index + consumed < len(template)
            and loop_form(template[index + consumed]) == form
            and highest_index(template[index + consumed]) == consumed + 1
        ):
            consumed += 1
        steps.append({"repeat": "rest", "argv": form})
        index += consumed
    return steps


def argv_of(step, state_row):
    if state_row["sources"][0] == state_row["executable"] and "argv_same_name" in step:
        return step["argv_same_name"]
    if not state_row["for_evaluation"] and "argv_no_eval" in step:
        return step["argv_no_eval"]
    return step["argv"]


def expand(steps, state_row):
    commands = []
    for step in steps:
        loops = range(1, len(state_row["sources"])) if step["repeat"] == "rest" else [0]
        for position in loops:
            commands.append(expand_command(argv_of(step, state_row), position, state_row))
    return commands


def expand_command(argv, position, state_row):
    out = []
    for element in argv:
        if element == "{sources}":
            out.extend(state_row["sources"])
        elif element == "{args}":
            out.extend(state_row["args"])
        elif element.startswith("{packaged:"):
            fixed, suffix = element[len("{packaged:") : -1].split(":")
            out.append(fixed)
            out.extend(stem_of(source) + suffix for source in state_row["sources"][1:])
        else:
            out.append(expand_element(element, position, state_row))
    return out


def expand_element(element, position, state_row):
    def substitute(found):
        token, index = found.group(1), found.group(2)
        chosen = position if index is None else int(index)
        if token == "exe":
            return state_row["executable"]
        if token == "exe_q":
            return shell_quote(state_row["executable"])
        if token == "main":
            return state_row["main"]
        if token == "arg":
            return state_row["args"][chosen]
        source = state_row["sources"][chosen]
        if token == "src":
            return source
        if token == "base":
            return os.path.basename(source)
        if token == "stem":
            return stem_of(source)
        return cap_of(source)

    return re.sub(r"\{(exe_q|exe|main|arg|src|base|stem|cap)(?::([0-9]+))?\}", substitute, element)


def situations(instance, executable, args):
    return {
        "one": state(instance, 1, executable, args),
        "two": state(instance, 2, executable, args),
        "three": state(instance, 3, executable, args),
        "plain": state(instance, 3, executable, args, for_evaluation=False),
        "quiet": state(instance, 1, executable, []),
        "same": state(instance, 1, executable, args, same_name=True),
    }


def state(instance, count, executable, args, for_evaluation=True, same_name=False):
    extension = instance.source_extensions[0]
    sources = ["sub/alpha" + extension] if same_name else ["sub/" + name + extension for name in ("alpha", "bravo", "charlie")][:count]
    return {
        "sources": sources,
        "executable": sources[0] if same_name else executable,
        "main": "MainClass",
        "args": list(args),
        "for_evaluation": for_evaluation,
    }


def analyse(key, instance, base_module):
    executable = "executable name" + instance.executable_extension
    args = ["argumentone", "argumenttwo"]
    rows = situations(instance, executable, args)

    compile_steps = derive_steps(tokenize(compile_of(instance, rows["three"]), rows["three"]), key + " compile")
    run_steps = derive_steps(
        tokenize(eval_of(instance, rows["one"]), dict(rows["one"], sources=[])), key + " run"
    )

    plain_steps = derive_steps(
        tokenize(compile_of(instance, rows["plain"]), rows["plain"]), key + " compile without EVAL"
    )
    if [step["repeat"] for step in plain_steps] != [step["repeat"] for step in compile_steps]:
        problem("%s: for_evaluation changes the shape of the compilation" % key)
    else:
        for step, without in zip(compile_steps, plain_steps):
            if step["argv"] != without["argv"]:
                step["argv_no_eval"] = without["argv"]

    if expand(compile_steps, rows["same"]) != compile_of(instance, rows["same"]):
        same_steps = derive_steps(tokenize(compile_of(instance, rows["same"]), rows["same"]), key + " same name")
        if len(same_steps) != len(compile_steps):
            problem("%s: the source-is-executable branch changes the step count" % key)
        for step, variant in zip(compile_steps, same_steps):
            if step["argv"] != variant["argv"]:
                step["argv_same_name"] = variant["argv"]

    for name, row in rows.items():
        if expand(compile_steps, row) != compile_of(instance, row):
            problem("%s: compilation template does not replay %s" % (key, name))
        if expand(run_steps, row) != eval_of(instance, row):
            problem("%s: evaluation template does not replay %s" % (key, name))

    return {
        "key": key,
        "module": instance.__class__.__module__,
        "class": instance.__class__.__name__,
        "name": instance.name,
        "base": "CompiledLanguage" if isinstance(instance, base_module.CompiledLanguage) else "Language",
        "source_extension": instance.source_extensions[0],
        "source_extensions": instance.source_extensions,
        "header_extensions": instance.header_extensions,
        "object_extensions": instance.object_extensions,
        "executable_extension": instance.executable_extension,
        "requires_multithreading": instance.requires_multithreading,
        "compile": compile_steps,
        "run": run_steps,
        "rows": rows,
    }


def compile_of(instance, state_row):
    return instance.get_compilation_commands(
        list(state_row["sources"]), state_row["executable"], state_row["for_evaluation"]
    )


def eval_of(instance, state_row):
    return instance.get_evaluation_commands(
        state_row["executable"], state_row["main"], list(state_row["args"])
    )


def residual(key, kind, note):
    return {"language": key, "kind": kind, "note": note}


def residuals_of(row):
    out = []
    used = [step["argv"] for step in row["compile"]]
    if any("{packaged:" in element for argv in used for element in argv):
        out.append(residual(row["key"], "packaged list", "the packaged file list is not a literal template: the first source becomes one fixed name and each later source its own stem plus suffix"))
    if any("{cap:" in element or "{cap}" in element for argv in used for element in argv):
        out.append(residual(row["key"], "capitalised name", "symlinks rename a source by capitalising its basename, keeping the directory prefix"))
    if any("argv_same_name" in step for step in row["compile"]):
        out.append(residual(row["key"], "source is the executable", "the compilation differs when the first source filename is also the executable filename"))
    if any("argv_no_eval" in step for step in row["compile"]):
        out.append(residual(row["key"], "for_evaluation", "compiling with for_evaluation false drops the evaluation define"))
    if row["base"] == "Language":
        out.append(residual(row["key"], "run command", "the class spells its own run command instead of the compiled-language default"))
    if getattr(row["_instance"], "USE_JAR", False):
        out.append(residual(row["key"], "packaging", "the class's USE_JAR is true, so its zip and unzip branch is unreachable and is not in this table"))
    return out


def escape(text):
    return text.replace("\\", "\\\\").replace('"', '\\"')


def emit_list(values):
    return "[" + ", ".join('"%s"' % escape(value) for value in values) + "]"


def emit(rows, files):
    lines = [
        "# Language registry, generated by verify/data/languages.sh from the Python classes. Do not edit.",
        "# One row per language registered in src/setup.py. Each command template is the argv the class",
        "# builds, with the scenario's values replaced by the token that stands for them:",
        "#   {exe} executable filename, {exe_q} the same quoted for the shell, {main} main class,",
        "#   {sources} every source in order, {args} every argument, {src:N} source N as given,",
        "#   {base:N} its basename, {stem:N} its basename without extension, {cap:N} that basename",
        "#   capitalised, {packaged:fixed:suffix} the packaged file list (fixed for the first source,",
        "#   stem plus suffix for each later one).",
        "# repeat = \"once\" emits one command, repeat = \"rest\" one per source after the first, with the",
        "# bare tokens {src} {base} {stem} {cap} bound to that source.",
        "# A row under replay is the argv the Python class produced for that scenario, verbatim.",
        "",
        "[meta]",
        "generated_by = \"verify/data/languages.sh\"",
        "registry = \"src/setup.py\"",
        "class_files = %d" % len(files),
        "registered = %d" % len(rows),
        "replay_rows = %d" % sum(len(row["rows"]) for row in rows),
        "",
    ]
    for row in rows:
        lines.append("[[language]]")
        for field in (
            "key",
            "module",
            "class",
            "name",
            "base",
            "source_extension",
            "executable_extension",
        ):
            lines.append('%s = "%s"' % (field, escape(row[field])))
        lines.append("requires_multithreading = %s" % str(row["requires_multithreading"]).lower())
        lines.append("source_extensions = %s" % emit_list(row["source_extensions"]))
        lines.append("header_extensions = %s" % emit_list(row["header_extensions"]))
        lines.append("object_extensions = %s" % emit_list(row["object_extensions"]))
        lines.append("")
        for step in row["compile"]:
            lines.append("[[language.compile]]")
            lines.append('repeat = "%s"' % step["repeat"])
            lines.append("argv = %s" % emit_list(step["argv"]))
            if "argv_no_eval" in step:
                lines.append("argv_no_eval = %s" % emit_list(step["argv_no_eval"]))
            if "argv_same_name" in step:
                lines.append("argv_same_name = %s" % emit_list(step["argv_same_name"]))
            lines.append("")
        for step in row["run"]:
            lines.append("[[language.run]]")
            lines.append('repeat = "%s"' % step["repeat"])
            lines.append("argv = %s" % emit_list(step["argv"]))
            lines.append("")
        for name, row_state in row["rows"].items():
            lines.append("[[language.replay]]")
            lines.append('id = "%s"' % name)
            lines.append("for_evaluation = %s" % str(row_state["for_evaluation"]).lower())
            lines.append("sources = %s" % emit_list(row_state["sources"]))
            lines.append('executable = "%s"' % escape(row_state["executable"]))
            lines.append('main = "%s"' % escape(row_state["main"]))
            lines.append("args = %s" % emit_list(row_state["args"]))
            lines.append("compile = [%s]" % ", ".join(emit_list(command) for command in compile_of_row(row, row_state)))
            lines.append("run = [%s]" % ", ".join(emit_list(command) for command in eval_of_row(row, row_state)))
            lines.append("")
    for row in rows:
        for item in residuals_of(row):
            lines.append("[[residual]]")
            lines.append('language = "%s"' % escape(item["language"]))
            lines.append('kind = "%s"' % escape(item["kind"]))
            lines.append('note = "%s"' % escape(item["note"]))
            lines.append("")
    return "\n".join(lines).rstrip("\n") + "\n"


def compile_of_row(row, state_row):
    return row["_instance"].get_compilation_commands(list(state_row["sources"]), state_row["executable"], state_row["for_evaluation"])


def eval_of_row(row, state_row):
    return row["_instance"].get_evaluation_commands(state_row["executable"], state_row["main"], list(state_row["args"]))


def main():
    base_module = install_packages()
    entries = registry()
    files = class_files()
    registered = [module.rsplit(".", 1)[-1] for _key, module, _class in entries]
    if [name for name in files if name not in registered]:
        problem("class files not registered: " + ", ".join(name for name in files if name not in registered))
    if [name for name in registered if name not in files]:
        problem("registered modules without a class file: " + ", ".join(name for name in registered if name not in files))

    rows = []
    for key, module, class_name in entries:
        loaded = load_module(module, os.path.join(LANG_DIR, module.rsplit(".", 1)[-1] + ".py"))
        instance = getattr(loaded, class_name)()
        row = analyse(key, instance, base_module)
        row["_instance"] = instance
        rows.append(row)

    if PROBLEMS:
        sys.stderr.write("".join("languages: %s\n" % message for message in PROBLEMS))
        return 1
    sys.stdout.write(emit(rows, files))
    return 0


sys.exit(main())
LANGUAGES_PY
}

main() {
  [[ -d "$ROOT/src/cms/grading/languages" ]] || fail "missing $ROOT/src/cms/grading/languages"
  command -v python3 >/dev/null 2>&1 || fail "python3 is not installed"
  local mode="${1:-}"
  if [[ -z "$mode" ]]; then
    generate >"$OUT" || fail "the extractor failed"
    printf 'languages: %s (%s languages, %s replay rows)\n' \
      "$OUT" "$(reason "$OUT")" "$(grep -cF '[[language.replay]]' "$OUT")"
    return 0
  fi
  [[ "$mode" == "--check" ]] || fail "unknown argument $mode"
  fresh="$(mktemp)"
  trap 'rm -f "$fresh"' EXIT
  generate >"$fresh" || fail "the extractor failed"
  if ! diff -u "$OUT" "$fresh" >&2; then
    fail "$OUT does not match the tree"
  fi
  printf 'languages: %s matches the tree (%s languages)\n' "$OUT" "$(reason "$OUT")"
}

main "$@"
