"""Build the build recipes from the shared head and tail and each kind's playbook.

boxxy has no include mechanism, so each prompt file holds the whole text. Run this after a change to a
part, and never edit a prompts/build-*.md file by hand:  python3 deployment/parts/assemble.py

The v1 prompts read the old template variables. The v2 prompts read the build step's input as JSON,
and end with the step's outcome as structured output.
"""
import pathlib

root = pathlib.Path(__file__).resolve().parent.parent
parts = root / "parts"

OPENINGS = {
    "bug": "Fix this bug in {{ repo }} and open a pull request.",
    "feature": "Build this in {{ repo }} and open a pull request.",
    "designed-feature": "Build this design in {{ repo }} and open a pull request.",
    "improvement": "Improve this in {{ repo }} and open a pull request.",
    "chore": "Do this maintenance in {{ repo }} and open a pull request.",
    "refactor": "Refactor this code in {{ repo }} and open a pull request.",
    "perf": "Make this faster in {{ repo }} and open a pull request.",
    "hillclimb": "Move this number to its target in {{ repo }} and open a pull request.",
}

# Each version's head and tail, and the playbook part each kind of that version reads. A v2 playbook
# drops the v1 wording that called boxxy to close out, and the bug's has the agent read Grafana, which
# only the v2 recipe's agent can.
VERSIONS = {
    "v1": (
        "build-head.md",
        "build-tail.md",
        {
            "bug": "playbook-bug.md",
            "feature": "playbook-feature.md",
            "chore": "playbook-chore.md",
            "refactor": "playbook-refactor.md",
            "perf": "playbook-perf.md",
            "hillclimb": "playbook-hillclimb.md",
        },
    ),
    "v2": (
        "build-head-v2.md",
        "build-tail-v2.md",
        {
            "bug": "playbook-bug-v2.md",
            "feature": "playbook-feature-v2.md",
            "designed-feature": "playbook-designed-feature-v2.md",
            "improvement": "playbook-feature-v2.md",
            "chore": "playbook-chore.md",
            "refactor": "playbook-refactor.md",
            "perf": "playbook-perf.md",
            "hillclimb": "playbook-hillclimb-v2.md",
        },
    ),
}

for version, (head_name, tail_name, playbooks) in VERSIONS.items():
    head = (parts / head_name).read_text()
    tail = (parts / tail_name).read_text()

    for kind, playbook in playbooks.items():
        steps = (parts / playbook).read_text()
        text = OPENINGS[kind] + " " + head.rstrip("\n") + "\n\n" + steps + "\n" + tail
        (root / "prompts" / f"build-{kind}-{version}.md").write_text(text)
        print(kind, version, len(text.splitlines()))
