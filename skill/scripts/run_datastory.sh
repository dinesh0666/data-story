#!/bin/bash
# DataStory — Orchestrator
# Profiles data, calls Claude API for narrative, generates .docx report
# Usage: bash run_datastory.sh <filepath> [--output output.docx]
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# ── Check deps ──────────────────────────────────────────────────────────────
echo "🔍 Checking dependencies..."

if ! command -v python3 &>/dev/null; then
  echo "❌ python3 not found. Install Python 3.8+."
  exit 1
fi

if ! command -v node &>/dev/null; then
  echo "❌ node not found. Install Node.js 18+."
  exit 1
fi

python3 -c "import pandas" 2>/dev/null || {
  echo "📦 Installing pandas and openpyxl..."
  pip install pandas openpyxl --break-system-packages -q
}

if ! node -e "require('docx')" 2>/dev/null; then
  echo "📦 Installing docx..."
  npm install -g docx -q
fi

# ── Args ─────────────────────────────────────────────────────────────────────
FILEPATH="${1:-}"
OUTPUT_FLAG=""

if [ -z "$FILEPATH" ]; then
  echo "❌ Usage: bash run_datastory.sh <filepath.csv|.xlsx> [--output report.docx]"
  exit 1
fi

if [ "$2" = "--output" ] && [ -n "$3" ]; then
  OUTPUT_FLAG="$3"
fi

BASENAME=$(basename "$FILEPATH" | sed 's/\.[^.]*$//')
PROFILE_JSON="/tmp/datastory_profile_$$.json"
PAYLOAD_JSON="/tmp/datastory_payload_$$.json"
OUTPUT_DOCX="${OUTPUT_FLAG:-datastory_${BASENAME}.docx}"

echo "📊 Step 1/3 — Profiling data: $FILEPATH"
python3 "$SCRIPT_DIR/profile_data.py" "$FILEPATH" > "$PROFILE_JSON"
ROWS=$(python3 -c "import json,sys; d=json.load(open('$PROFILE_JSON')); print(d['shape']['rows'])")
COLS=$(python3 -c "import json,sys; d=json.load(open('$PROFILE_JSON')); print(d['shape']['columns'])")
echo "   ✓ $ROWS rows × $COLS columns"

echo "🤖 Step 2/3 — Generating narrative with Claude..."
python3 - "$PROFILE_JSON" "$PAYLOAD_JSON" <<'PYEOF'
import sys, json, urllib.request, os

profile_path = sys.argv[1]
payload_path = sys.argv[2]

with open(profile_path) as f:
    profile = json.load(f)

api_key = os.environ.get("ANTHROPIC_API_KEY", "")
if not api_key:
    print("   ⚠️  ANTHROPIC_API_KEY not set. Skipping AI narrative.")
    narrative = {
        "executive_summary": "AI narrative skipped — set ANTHROPIC_API_KEY to enable.",
        "dataset_overview": f"Dataset has {profile['shape']['rows']} rows and {profile['shape']['columns']} columns.",
        "key_findings": ["Run with ANTHROPIC_API_KEY to generate AI insights."],
        "anomalies": [],
        "column_insights": [],
        "data_quality_score": 0,
        "data_quality_label": "Unknown",
        "data_quality_assessment": "Set ANTHROPIC_API_KEY and re-run to get AI quality assessment.",
        "recommended_next_steps": ["Set ANTHROPIC_API_KEY environment variable and re-run."]
    }
else:
    system_prompt = """You are a senior data analyst writing an executive data story report.
Given a statistical profile, return ONLY valid JSON with these keys:
executive_summary, dataset_overview, key_findings (array of 5), anomalies (array),
column_insights (array of {column, insight}), data_quality_score (int 0-100),
data_quality_label (Poor/Fair/Good/Excellent), data_quality_assessment, recommended_next_steps (array of 3)."""

    # Slim the profile to avoid bloating prompt
    slim = {**profile, "sample_rows": profile["sample_rows"][:3],
            "columns": [{**c, "top_values": dict(list((c.get("top_values") or {}).items())[:3])} for c in profile["columns"]]}

    body = json.dumps({
        "model": "claude-sonnet-4-20250514",
        "max_tokens": 4000,
        "system": system_prompt,
        "messages": [{"role": "user", "content": f"Dataset profile:\n{json.dumps(slim, indent=2)}"}]
    }).encode()

    req = urllib.request.Request(
        "https://api.anthropic.com/v1/messages",
        data=body,
        headers={"Content-Type": "application/json", "x-api-key": api_key, "anthropic-version": "2023-06-01"}
    )
    with urllib.request.urlopen(req) as resp:
        result = json.loads(resp.read())
    text = result["content"][0]["text"].strip().lstrip("```json").lstrip("```").rstrip("```").strip()
    narrative = json.loads(text)

payload = {"profile": profile, "narrative": narrative, "filename": profile["file"]}
with open(payload_path, "w") as f:
    json.dump(payload, f)
print("   ✓ Narrative generated")
PYEOF

echo "📄 Step 3/3 — Generating Word report: $OUTPUT_DOCX"
node "$SCRIPT_DIR/generate_report.js" "$PAYLOAD_JSON" "$OUTPUT_DOCX"

# Cleanup temp files
rm -f "$PROFILE_JSON" "$PAYLOAD_JSON"

echo ""
echo "✅ Done! Report saved: $OUTPUT_DOCX"
echo "   Open in Word, Google Docs, or LibreOffice."
