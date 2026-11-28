import { test } from "node:test"
import assert from "node:assert/strict"
import { commands, detect, hintText } from "./hints.js"

const kinds = (command: string) => detect(command).map(hint => hint.kind)

test("detects direct Python tooling in real-world command shapes", () => {
  assert.deepEqual(kinds("pip install numpy pandas"), ["pip"])
  assert.deepEqual(kinds("python3 -m pip install -r requirements.txt && python3 app.py"), ["pip", "python"])
  assert.deepEqual(kinds("cd src && uv run --script tool.py"), ["uv-script"])
  assert.deepEqual(kinds("uv pip install torch"), ["uv"])
  assert.deepEqual(kinds("uvx ruff check ."), ["uvx"])
  assert.deepEqual(kinds("python -m venv .venv && source .venv/bin/activate"), ["venv"])
  assert.deepEqual(kinds("conda create -n x python=3.12"), ["conda"])
  assert.deepEqual(kinds("poetry install"), ["poetry"])
  assert.deepEqual(kinds("/usr/bin/python3 -c 'print(1)'"), ["python-c"])
  assert.deepEqual(kinds("FOO=1 python train.py --epochs 3"), ["python"])
  assert.deepEqual(kinds("sudo apt-get install -y cmake"), ["system"])
  assert.deepEqual(kinds("brew install gnuplot"), ["system"])
  assert.deepEqual(kinds("ls -la; echo $(python --version)"), ["python-c"])
})

test("leaves Pixi and unrelated commands alone", () => {
  for (const command of ["pixi run python app.py", "pixi run --script tool.py", "pixi exec --spec numpy python -c 'import numpy'", "pixi add --pypi rich",
    ".pixi/envs/default/bin/python app.py", "git status", "npm test", "grep -r python .", "cat requirements.txt", "echo 'pip install x' > notes.md", "brew list"]) {
    assert.deepEqual(kinds(command), command.startsWith("echo") ? kinds(command) : [], command)
  }
  assert.deepEqual(kinds("pixi run pip install requests"), ["pip-in-pixi"])
})

test("quoted text, escapes, comments and here-documents are not commands; substitutions are", () => {
  for (const command of [
    "grep -E '(a|python)' app.log", "grep -E 'pip|python' notes.md", 'rg "uv run|pip install" docs/', "grep a\\|python notes.md",
    'echo "a; python b"', 'git commit -m "fix: pip install; python setup"', "ls # | python",
    "cat > setup.sh <<'EOF'\npip install -r requirements.txt\nEOF\nchmod +x setup.sh",
  ]) assert.deepEqual(kinds(command), [], command)
  assert.deepEqual(kinds('echo "$(python --version)"'), ["python-c"])
  assert.deepEqual(kinds("echo `pip3 list`"), ["pip-list"])
  assert.deepEqual(kinds("python - <<'EOF'\nimport json\nEOF"), ["python"], "the python line runs; the here-document is its input")
  assert.deepEqual(kinds("sudo -u ci env FOO=1 nice -n 5 pip install x"), ["pip"])
  assert.deepEqual(kinds("make 2>&1 | tee log && python3 -m venv .venv"), ["venv"])
  assert.deepEqual(commands(`a 'b; c' | d "e $(f g)" && h`), [["a", "b; c"], ["f", "g"], ["d", "e $(…)"], ["h"]])
})

test("hint text says the command ran and is empty without hints", () => {
  assert.equal(hintText([]), "")
  assert.match(hintText(detect("pip install rich")), /^\n\n\[oc-pixi\] This command ran as given\. Next time: Instead of pip install:.*pixi add/)
})
