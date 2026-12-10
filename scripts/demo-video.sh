#!/usr/bin/env bash
# Repeatable 2-space / 3-agent live demo setup for the Burn The Chat 1-minute video.
# Runs completely inside the isolated headless sandbox (`scripts/sandbox`).
#
# Usage:
#   ./scripts/demo-video.sh up      # start sandbox, 2 spaces, 3 agents, live git repo
#   ./scripts/demo-video.sh down    # tear down sandbox cleanly
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/.." && pwd)
SB="$here/sandbox"

if [[ "${1:-up}" == "down" ]]; then
  exec "$SB" down
fi

"$SB" up
ROOT=$("$SB" root)

# Install current mods/herdr-inbox
mkdir -p "$ROOT/home/mods/herdr-inbox/icons" "$ROOT/home/mods/herdr-inbox/reference"
cp "$repo/mods/herdr-inbox/"{mod.json,main.js,coordinator.js,renderer.js,library.js,lang-core.js,config.json,SKILL.md} "$ROOT/home/mods/herdr-inbox/"
cp "$repo/mods/herdr-inbox/icons/inbox.svg" "$ROOT/home/mods/herdr-inbox/icons/"
cp "$repo/mods/herdr-inbox/reference/"*.md "$ROOT/home/mods/herdr-inbox/reference/"

# Layout with optional Inbox block in sidebar
python3 -c '
import json
d = json.load(open("'"$ROOT"'/home/layouts/main.json"))
d["title"] = "Herdr + Inbox"
d.pop("cloned_from", None)
d.setdefault("options", {})["inbox"] = {
    "kind": "switch",
    "label": "Inbox",
    "default": True,
    "set": {
        "on": { "inbox": { "hidden": False } },
        "off": { "inbox": { "hidden": True } }
    }
}
def insert(n):
    if n.get("id") == "sidebar-lists":
        n["children"].insert(1, {
            "id": "inbox",
            "type": "block",
            "hidden": True,
            "content": { "mod": "herdr-inbox", "props": { "mode": "sidebar" } }
        })
        return True
    return any(insert(c) for c in n.get("children", []))
assert insert(d)
json.dump(d, open("'"$ROOT"'/home/layouts/inbox-demo.json", "w"), indent=2)
'

# Real git repo for Beat 4 live git_diff_stat table
GREPO="$ROOT/api-service"
mkdir -p "$GREPO/src"
(
  cd "$GREPO"
  git init -q
  git config user.email "demo@herdr.dev"
  git config user.name "Demo"
  printf "export function verify(tok) { return Boolean(tok); }\n" > src/auth.js
  printf "export const TTL_SEC = 60;\n" > src/cache.js
  git add . && git commit -q -m "init"
  printf "export function verify(tok) {\n  if (!tok || tok.length < 16) return false;\n  return tok.startsWith('hdr_');\n}\n" > src/auth.js
  printf "export const TTL_SEC = 300;\nexport const MAX_ITEMS = 5000;\n" > src/cache.js
)

cat > "$ROOT/demo-agent.py" << 'EOF'
import os, sys
role, app, state, root = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
tid = os.environ.get("HC_TERMINAL_ID", "unknown")
with open(f"{root}/{role}.tid", "w") as f:
    f.write(tid)
sys.stdout.write(f"\x1b]7501;state={state}:app={app}\x1b\\")
sys.stdout.write(f"\x1b[1;36m{app}\x1b[0m ({tid}) — {role}\n")
sys.stdout.flush()
for line in sys.stdin:
    sys.stdout.write(f"\x1b[1;32m[herdr-inbox] received:\x1b[0m {line}")
    sys.stdout.flush()
EOF

# Space 1: halo-training (2 agents: tech-lead + eval-runner)
"$SB" do space.new "{\"name\":\"halo-training\",\"tab\":\"tech-lead\",\"folder\":\"/tmp\",\"argv\":[\"python3\",\"$ROOT/demo-agent.py\",\"a1\",\"claude-code\",\"done\",\"$ROOT\"]}"
"$SB" do tab.new "{\"name\":\"eval-runner\",\"folder\":\"/tmp\",\"argv\":[\"python3\",\"$ROOT/demo-agent.py\",\"a2\",\"codex\",\"working\",\"$ROOT\"]}"

# Space 2: api-service (1 agent editing real git repo)
"$SB" do space.new "{\"name\":\"api-service\",\"tab\":\"auth-refactor\",\"folder\":\"$GREPO\",\"argv\":[\"python3\",\"$ROOT/demo-agent.py\",\"a3\",\"claude-code\",\"working\",\"$ROOT\"]}"
sleep 1.2

T1=$(cat "$ROOT/a1.tid")
T2=$(cat "$ROOT/a2.tid")
T3=$(cat "$ROOT/a3.tid")

"$SB" do layout.switch '{"name":"inbox-demo"}'
sleep 0.5
"$SB" click 945 135 || true
sleep 0.4

mkdir -p "$ROOT/home/data/pages/$T1/patches" "$ROOT/home/data/pages/$T2/patches" "$ROOT/home/data/pages/$T3/patches"

cat > "$ROOT/home/data/pages/$T1/patches/1000-init.oui" << 'EOF'
root = Stack([hdr, dec_card, chart_card])
hdr = CardHeader("Halo H200 — P5 Smoke & Slop Terms", "Hopper h200x2 · waiting on 1 form before launch")

dec_card = Card([d_hdr, d_form])
d_hdr = CardHeader("Approve P5 smoke launch", "Pick budget cap, region, and reward toggles")
d_form = Form("p5_launch", d_btns, [fc_opt, fc_sel, fc_sw, fc_note])
d_btns = Buttons([b_go])
b_go = Button("Launch P5 smoke", @ToAssistant("Launch P5 smoke with selected config"), "primary")

fc_opt = FormControl("Run size", opt_cards)
opt_cards = OptionCards("size", "single", [o1, o2], null, "smoke")
o1 = OptionCard("smoke", "P5 smoke (200 steps, ~$5–8)", "Captures gpu_telemetry.csv before full run (Recommended)")
o2 = OptionCard("full", "Full P5 run (2,000 steps, ~$65)", "Skip smoke and run straight to checkpoint")

fc_sel = FormControl("Target cluster", sel_cluster)
sel_cluster = Select("cluster", [si1, si2], "Choose cluster", null, "h200x2")
si1 = SelectItem("h200x2", "HF Jobs · Hopper h200x2 (ready)")
si2 = SelectItem("b200x2", "HF Jobs · Blackwell b200x2 (queue ~12m)")

fc_sw = FormControl("#38 Slop penalty toggles", sw_grp)
sw_grp = SwitchGroup("slop", [sw1, sw2])
sw1 = SwitchItem("4-gram repetition penalty", "Cuts rollout loops", "ngram", true)
sw2 = SwitchItem("Cliche phrase list (#38)", "Soft penalty on top-40 phrases", "cliche", true)

fc_note = FormControl("Extra note", ta_note)
ta_note = TextArea("note", "Any overrides for this run...", 2)

chart_card = Card([c_hdr, loss_chart, pie_chart])
c_hdr = CardHeader("Reward & GPU time breakdown", "Last 4 checkpoints")
loss_chart = LineChart(["step 50", "step 100", "step 150", "step 200"], [Series("reward", [0.42, 0.58, 0.71, 0.79])])
pie_chart = PieChart(["Rollout decode (GPU 1)", "Trainer step (GPU 0)", "Eval & IO"], [64, 24, 12])
EOF

cat > "$ROOT/home/data/pages/$T2/patches/1000-init.oui" << 'EOF'
root = Stack([hdr, bar])
hdr = CardHeader("Benchmark Suite (16k ctx)", "Running 42/60 prompts...")
bar = SingleStackedBarChart(["Passed", "Running", "Queued"], [34, 8, 18])
EOF

cat > "$ROOT/home/data/pages/$T3/patches/1000-init.oui" << 'EOF'
root = Stack([hdr, d_tbl])
hdr = CardHeader("Auth & Cache Refactor", "Live git diff stat updates every 5s")
diff = Query("git_diff_stat", {}, { files: [] }, 5)
d_tbl = Table([Col("File", diff.files.file), Col("+", diff.files.added, "number"), Col("-", diff.files.removed, "number")])
EOF

sleep 1.5
"$SB" do tab.new "{\"name\":\"Page: halo-training ($T1)\",\"mod\":\"herdr-inbox\",\"props\":{\"mode\":\"page\",\"page\":\"$T1\"}}"
sleep 1.0
echo "Demo ready! T1=$T1 (halo-training/tech-lead), T2=$T2 (halo-training/eval-runner), T3=$T3 (api-service/auth-refactor)"
