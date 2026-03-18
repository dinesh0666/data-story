# DataStory — Auto Data Profiler + Narrative Generator

> Upload any CSV or Excel file → get an AI-written executive data report in seconds.

A Claude Skill + React Artifact built with the Claude-in-Claude pattern using the Anthropic API.

![DataStory](https://img.shields.io/badge/Claude-Skill-blueviolet) ![License](https://img.shields.io/badge/license-MIT-green)

![DataStory Demo](demo.gif)

---

## What it does

1. **Profiles your data** — shape, nulls, distributions, outliers per column
2. **Calls Claude** — generates an executive narrative: key findings, anomaly callouts, quality score, insights, next steps
3. **Outputs a polished report** — interactive in-browser UI or a downloadable `.docx` Word document

---

## Repo structure

```
data-story/
├── skill/
│   ├── SKILL.md                  ← Install this in Claude.ai as a Skill
│   └── scripts/
│       ├── profile_data.py       ← Python: CSV/XLSX → JSON profile
│       ├── generate_report.js    ← Node: profile + narrative → .docx
│       └── run_datastory.sh      ← Shell: full pipeline orchestrator
└── app/
    └── DataStory.jsx             ← React artifact (Claude-in-Claude)
```

---

## Using the Skill (Claude.ai)

Install `skill/SKILL.md` as a Claude Skill. Once installed, Claude auto-triggers DataStory when you:

- Upload a `.csv` or `.xlsx` and ask for analysis
- Say *"profile my data"*, *"generate a report from this file"*, *"what does this dataset say"*

---

## Using the CLI scripts

```bash
pip install pandas openpyxl
npm install -g docx

export ANTHROPIC_API_KEY=sk-ant-...
bash skill/scripts/run_datastory.sh sales_data.csv
# Output: datastory_sales_data.docx
```

---

## Using the React Artifact

`app/DataStory.jsx` is a self-contained React component for Claude Artifacts.
Drag-and-drop a CSV/XLSX — profiling happens client-side, narrative via Anthropic API.

---

## Report sections

| Section | Description |
|---|---|
| Executive Summary | AI-written takeaway for non-technical stakeholders |
| Dataset Overview | Shape, missing %, column type breakdown |
| Key Findings | 5 AI-generated data insights |
| Anomalies & Concerns | Auto-flagged issues + AI-detected concerns |
| Column Profiles | Type, null %, stats per column |
| Column Insights | Per-column AI commentary |
| Data Quality Score | 0–100 with label (Poor / Fair / Good / Excellent) |
| Recommended Next Steps | 3 actionable AI suggestions |
| Sample Data | First 5 rows |

---

## Requirements

- Python 3.8+ · `pandas` · `openpyxl`
- Node.js 18+ · `docx` (`npm install -g docx`)
- Anthropic API key (narrative only — profiling works without it)

---

Built by [@dinesh0666](https://github.com/dinesh0666) · Inspired by [awesome-claude-skills](https://github.com/ComposioHQ/awesome-claude-skills)
