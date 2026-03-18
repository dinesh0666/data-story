import { useState, useRef, useCallback } from "react";
import * as XLSX from "xlsx";

const ANTHROPIC_API = "https://api.anthropic.com/v1/messages";

const PROFILE_SYSTEM = `You are a senior data analyst writing an executive data story report.
Given a statistical profile of a dataset, generate rich, insightful analysis.
Return ONLY valid JSON (no markdown, no preamble) with this exact structure:
{
  "executive_summary": "3-4 sentence high-level takeaway for a non-technical executive",
  "dataset_overview": "2-3 sentences describing what this dataset appears to represent and its likely business context",
  "key_findings": ["finding 1", "finding 2", "finding 3", "finding 4", "finding 5"],
  "anomalies": ["anomaly or data quality concern 1", "anomaly 2"],
  "column_insights": [{"column": "col_name", "insight": "1-2 sentence insight about this column"}],
  "data_quality_score": 85,
  "data_quality_label": "Good",
  "data_quality_assessment": "paragraph on data quality: completeness, consistency, and recommendations",
  "recommended_next_steps": ["actionable step 1", "step 2", "step 3"]
}`;

function profileData(rawData) {
  if (!rawData || rawData.length === 0) return null;
  const columns = Object.keys(rawData[0]);
  const rows = rawData.length;
  const colProfiles = [];

  for (const col of columns) {
    const values = rawData.map(r => r[col]);
    const nullCount = values.filter(v => v === null || v === undefined || v === "").length;
    const nonNull = values.filter(v => v !== null && v !== undefined && v !== "");
    const uniqueCount = new Set(nonNull).size;

    const nums = nonNull.map(v => parseFloat(v)).filter(v => !isNaN(v));
    const isNumeric = nums.length > nonNull.length * 0.8 && nonNull.length > 0;

    let info = {
      name: col,
      null_count: nullCount,
      null_pct: rows > 0 ? Math.round((nullCount / rows) * 1000) / 10 : 0,
      unique_count: uniqueCount,
    };

    if (isNumeric && nums.length > 0) {
      const sorted = [...nums].sort((a, b) => a - b);
      const sum = nums.reduce((a, b) => a + b, 0);
      const mean = sum / nums.length;
      const median = sorted[Math.floor(sorted.length / 2)];
      const q1 = sorted[Math.floor(sorted.length * 0.25)];
      const q3 = sorted[Math.floor(sorted.length * 0.75)];
      const iqr = q3 - q1;
      const outliers = nums.filter(v => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr).length;
      const variance = nums.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / nums.length;
      info = { ...info, kind: "numeric", min: sorted[0], max: sorted[sorted.length - 1], mean: Math.round(mean * 100) / 100, median: Math.round(median * 100) / 100, std: Math.round(Math.sqrt(variance) * 100) / 100, q1: Math.round(q1 * 100) / 100, q3: Math.round(q3 * 100) / 100, outlier_count: outliers };
    } else {
      const freq = {};
      nonNull.forEach(v => { freq[String(v)] = (freq[String(v)] || 0) + 1; });
      const topValues = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 5);
      info = { ...info, kind: "categorical", top_values: Object.fromEntries(topValues) };
    }
    colProfiles.push(info);
  }

  const totalCells = rows * columns.length;
  const totalMissing = colProfiles.reduce((a, c) => a + c.null_count, 0);
  return {
    shape: { rows, columns: columns.length },
    missing_summary: { total_missing: totalMissing, total_cells: totalCells, missing_pct: Math.round((totalMissing / totalCells) * 1000) / 10 },
    columns: colProfiles,
    sample_rows: rawData.slice(0, 5)
  };
}

async function callClaude(profile) {
  // Slim the profile to avoid bloating the prompt — cap sample_rows and top_values
  const slimProfile = {
    ...profile,
    sample_rows: profile.sample_rows.slice(0, 3),
    columns: profile.columns.map(c => ({
      ...c,
      top_values: c.top_values
        ? Object.fromEntries(Object.entries(c.top_values).slice(0, 3))
        : undefined
    }))
  };

  const res = await fetch(ANTHROPIC_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4000,
      system: PROFILE_SYSTEM,
      messages: [{ role: "user", content: `Dataset profile:\n${JSON.stringify(slimProfile, null, 2)}` }]
    })
  });
  const data = await res.json();
  const text = data.content?.[0]?.text || "";
  // Strip markdown fences if present
  const clean = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    return JSON.parse(clean);
  } catch {
    // Attempt to extract first valid JSON object from the response
    const match = clean.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new Error(`Claude returned unexpected format. Response preview: ${clean.slice(0, 200)}`);
  }
}

const QualityRing = ({ score, label }) => {
  const r = 38; const circ = 2 * Math.PI * r;
  const dash = (score / 100) * circ;
  const color = score >= 80 ? "#22c55e" : score >= 60 ? "#f59e0b" : "#ef4444";
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
      <svg width="96" height="96" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={r} fill="none" stroke="var(--color-border-tertiary)" strokeWidth="7" />
        <circle cx="48" cy="48" r={r} fill="none" stroke={color} strokeWidth="7"
          strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
          transform="rotate(-90 48 48)" style={{ transition: "stroke-dasharray 1s ease" }} />
        <text x="48" y="44" textAnchor="middle" style={{ fill: "var(--color-text-primary)", fontSize: 20, fontWeight: 500 }}>{score}</text>
        <text x="48" y="60" textAnchor="middle" style={{ fill: "var(--color-text-secondary)", fontSize: 10 }}>/ 100</text>
      </svg>
      <span style={{ fontSize: 12, fontWeight: 500, color }}>{label}</span>
    </div>
  );
};

const StatCard = ({ label, value, sub }) => (
  <div style={{ background: "var(--color-background-secondary)", borderRadius: "var(--border-radius-md)", padding: "14px 16px", flex: 1, minWidth: 100 }}>
    <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 4 }}>{label}</div>
    <div style={{ fontSize: 22, fontWeight: 500, color: "var(--color-text-primary)" }}>{value}</div>
    {sub && <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", marginTop: 2 }}>{sub}</div>}
  </div>
);

const Badge = ({ text, color }) => (
  <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 99, background: color === "blue" ? "var(--color-background-info)" : color === "amber" ? "var(--color-background-warning)" : "var(--color-background-secondary)", color: color === "blue" ? "var(--color-text-info)" : color === "amber" ? "var(--color-text-warning)" : "var(--color-text-secondary)", fontWeight: 500, whiteSpace: "nowrap" }}>
    {text}
  </span>
);

const ColRow = ({ col }) => {
  const isNum = col.kind === "numeric";
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "10px 0", borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
      <div style={{ minWidth: 140 }}>
        <div style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)" }}>{col.name}</div>
        <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
          <Badge text={isNum ? "numeric" : col.kind} color={isNum ? "blue" : "default"} />
          {col.null_pct > 0 && <Badge text={`${col.null_pct}% null`} color={col.null_pct > 20 ? "amber" : "default"} />}
          {col.outlier_count > 0 && <Badge text={`${col.outlier_count} outliers`} color="amber" />}
        </div>
      </div>
      <div style={{ flex: 1, fontSize: 12, color: "var(--color-text-secondary)", lineHeight: 1.7 }}>
        {isNum ? (
          <span>min <b style={{ color: "var(--color-text-primary)" }}>{col.min}</b> · mean <b style={{ color: "var(--color-text-primary)" }}>{col.mean}</b> · max <b style={{ color: "var(--color-text-primary)" }}>{col.max}</b> · σ {col.std}</span>
        ) : col.top_values ? (
          <span>{Object.entries(col.top_values).slice(0, 3).map(([k, v]) => `${k} (${v})`).join(" · ")}</span>
        ) : null}
      </div>
      <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", minWidth: 50, textAlign: "right" }}>{col.unique_count} uniq</div>
    </div>
  );
};

export default function DataStory() {
  const [stage, setStage] = useState("upload");
  const [fileName, setFileName] = useState("");
  const [profile, setProfile] = useState(null);
  const [narrative, setNarrative] = useState(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [loadMsg, setLoadMsg] = useState("");
  const fileRef = useRef();

  const parseFile = useCallback(async (file) => {
    setFileName(file.name);
    setStage("profiling");
    setLoadMsg("Parsing your data...");
    setError("");
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rawData = XLSX.utils.sheet_to_json(ws, { defval: "" });
      if (!rawData.length) throw new Error("File appears empty or unreadable.");
      const prof = profileData(rawData);
      setProfile(prof);
      setLoadMsg("Generating narrative with Claude...");
      const narr = await callClaude(prof);
      setNarrative(narr);
      setStage("result");
    } catch (e) {
      setError(e.message || "Something went wrong.");
      setStage("upload");
    }
  }, []);

  const onDrop = useCallback((e) => {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) parseFile(file);
  }, [parseFile]);

  const onFileChange = (e) => { if (e.target.files[0]) parseFile(e.target.files[0]); };

  if (stage === "upload") return (
    <div style={{ padding: "2rem 1.5rem", fontFamily: "var(--font-sans)" }}>
      <div style={{ marginBottom: "1.5rem" }}>
        <h2 style={{ fontSize: 22, fontWeight: 500, margin: 0, color: "var(--color-text-primary)" }}>DataStory</h2>
        <p style={{ fontSize: 14, color: "var(--color-text-secondary)", margin: "6px 0 0" }}>Upload any CSV or Excel file → get an AI-generated executive data narrative instantly.</p>
      </div>
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => fileRef.current.click()}
        style={{ border: `1.5px dashed ${dragging ? "var(--color-border-info)" : "var(--color-border-secondary)"}`, borderRadius: "var(--border-radius-lg)", padding: "3rem 2rem", textAlign: "center", cursor: "pointer", background: dragging ? "var(--color-background-info)" : "var(--color-background-secondary)", transition: "all 0.15s" }}
      >
        <div style={{ fontSize: 28, marginBottom: 12 }}>📊</div>
        <div style={{ fontSize: 14, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 6 }}>Drop your file here or click to browse</div>
        <div style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>.csv · .xlsx · .xls supported</div>
        <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" onChange={onFileChange} style={{ display: "none" }} />
      </div>
      {error && <div style={{ marginTop: 12, padding: "10px 14px", background: "var(--color-background-danger)", borderRadius: "var(--border-radius-md)", fontSize: 13, color: "var(--color-text-danger)" }}>{error}</div>}
      <div style={{ marginTop: "1.5rem", display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
        {[["Profile", "Nulls, outliers, distributions per column"],["Narrative", "AI-written executive summary & insights"],["Quality Score", "Automated data health assessment"]].map(([t, d]) => (
          <div key={t} style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-md)", padding: "12px 14px" }}>
            <div style={{ fontSize: 12, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 4 }}>{t}</div>
            <div style={{ fontSize: 11, color: "var(--color-text-secondary)", lineHeight: 1.5 }}>{d}</div>
          </div>
        ))}
      </div>
    </div>
  );

  if (stage === "profiling") return (
    <div style={{ padding: "3rem 1.5rem", textAlign: "center", fontFamily: "var(--font-sans)" }}>
      <div style={{ width: 40, height: 40, border: "3px solid var(--color-border-tertiary)", borderTop: "3px solid var(--color-text-info)", borderRadius: "50%", margin: "0 auto 1.5rem", animation: "spin 0.8s linear infinite" }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
      <div style={{ fontSize: 15, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 6 }}>{loadMsg}</div>
      <div style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>{fileName}</div>
    </div>
  );

  if (stage === "result" && profile && narrative) {
    const numericCols = profile.columns.filter(c => c.kind === "numeric").length;
    const catCols = profile.columns.filter(c => c.kind === "categorical").length;
    const highNullCols = profile.columns.filter(c => c.null_pct > 20);

    return (
      <div style={{ fontFamily: "var(--font-sans)", padding: "1.5rem" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "1.5rem" }}>
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 500, margin: 0, color: "var(--color-text-primary)" }}>Data Story Report</h2>
            <div style={{ fontSize: 12, color: "var(--color-text-tertiary)", marginTop: 4 }}>{fileName}</div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => { setStage("upload"); setProfile(null); setNarrative(null); }} style={{ fontSize: 12, padding: "6px 14px", borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "transparent", color: "var(--color-text-primary)", cursor: "pointer" }}>
              ← New file
            </button>
          </div>
        </div>

        {/* Stats row */}
        <div style={{ display: "flex", gap: 10, marginBottom: "1.25rem", flexWrap: "wrap" }}>
          <StatCard label="Rows" value={profile.shape.rows.toLocaleString()} />
          <StatCard label="Columns" value={profile.shape.columns} sub={`${numericCols} numeric · ${catCols} categorical`} />
          <StatCard label="Missing" value={`${profile.missing_summary.missing_pct}%`} sub={`${profile.missing_summary.total_missing.toLocaleString()} cells`} />
          <StatCard label="Unique values" value={profile.columns.reduce((a, c) => a + c.unique_count, 0).toLocaleString()} />
        </div>

        {/* Executive summary + quality ring */}
        <div style={{ display: "flex", gap: 14, marginBottom: "1.25rem", background: "var(--color-background-info)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1.25rem" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 11, fontWeight: 500, color: "var(--color-text-info)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>Executive Summary</div>
            <p style={{ fontSize: 14, color: "var(--color-text-primary)", lineHeight: 1.7, margin: "0 0 8px" }}>{narrative.executive_summary}</p>
            <p style={{ fontSize: 13, color: "var(--color-text-secondary)", lineHeight: 1.6, margin: 0 }}>{narrative.dataset_overview}</p>
          </div>
          <QualityRing score={narrative.data_quality_score || 75} label={narrative.data_quality_label || "Fair"} />
        </div>

        {/* Key findings */}
        <div style={{ marginBottom: "1.25rem", background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1.25rem" }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 12 }}>Key Findings</div>
          {narrative.key_findings?.map((f, i) => (
            <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 8 }}>
              <span style={{ minWidth: 20, height: 20, borderRadius: "50%", background: "var(--color-background-secondary)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 500, color: "var(--color-text-secondary)", flexShrink: 0, marginTop: 1 }}>{i + 1}</span>
              <span style={{ fontSize: 13, color: "var(--color-text-primary)", lineHeight: 1.6 }}>{f}</span>
            </div>
          ))}
        </div>

        {/* Anomalies */}
        {(narrative.anomalies?.length > 0 || highNullCols.length > 0) && (
          <div style={{ marginBottom: "1.25rem", background: "var(--color-background-warning)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1.25rem" }}>
            <div style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-warning)", marginBottom: 10 }}>⚠ Anomalies & Concerns</div>
            {narrative.anomalies?.map((a, i) => <div key={i} style={{ fontSize: 13, color: "var(--color-text-primary)", marginBottom: 6, lineHeight: 1.6 }}>• {a}</div>)}
            {highNullCols.map(c => <div key={c.name} style={{ fontSize: 13, color: "var(--color-text-primary)", marginBottom: 6 }}>• Column <b>{c.name}</b> has {c.null_pct}% missing values — consider imputation or exclusion.</div>)}
          </div>
        )}

        {/* Column profiles */}
        <div style={{ marginBottom: "1.25rem", background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1.25rem" }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 4 }}>Column Profiles</div>
          <div style={{ fontSize: 12, color: "var(--color-text-tertiary)", marginBottom: 12 }}>{profile.columns.length} columns</div>
          {profile.columns.map(col => <ColRow key={col.name} col={col} />)}
        </div>

        {/* Column insights */}
        {narrative.column_insights?.length > 0 && (
          <div style={{ marginBottom: "1.25rem", background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1.25rem" }}>
            <div style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 12 }}>Column Insights</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 10 }}>
              {narrative.column_insights.map((ci, i) => (
                <div key={i} style={{ background: "var(--color-background-secondary)", borderRadius: "var(--border-radius-md)", padding: "10px 12px" }}>
                  <div style={{ fontSize: 11, fontWeight: 500, color: "var(--color-text-info)", marginBottom: 4 }}>{ci.column}</div>
                  <div style={{ fontSize: 12, color: "var(--color-text-secondary)", lineHeight: 1.6 }}>{ci.insight}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Data quality + next steps */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: "1.25rem" }}>
          <div style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1.25rem" }}>
            <div style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 10 }}>Data Quality Assessment</div>
            <p style={{ fontSize: 13, color: "var(--color-text-secondary)", lineHeight: 1.7, margin: 0 }}>{narrative.data_quality_assessment}</p>
          </div>
          <div style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1.25rem" }}>
            <div style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 10 }}>Recommended Next Steps</div>
            {narrative.recommended_next_steps?.map((s, i) => (
              <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "flex-start" }}>
                <span style={{ fontSize: 10, fontWeight: 500, color: "var(--color-text-info)", minWidth: 14, marginTop: 3 }}>{i + 1}.</span>
                <span style={{ fontSize: 13, color: "var(--color-text-secondary)", lineHeight: 1.6 }}>{s}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Sample data */}
        <div style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1.25rem" }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)", marginBottom: 12 }}>Sample Data (first 5 rows)</div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", fontSize: 11, borderCollapse: "collapse", tableLayout: "fixed" }}>
              <thead>
                <tr>{profile.columns.map(c => <th key={c.name} style={{ padding: "6px 10px", textAlign: "left", fontWeight: 500, color: "var(--color-text-secondary)", background: "var(--color-background-secondary)", borderBottom: "0.5px solid var(--color-border-tertiary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.name}</th>)}</tr>
              </thead>
              <tbody>
                {profile.sample_rows.map((row, i) => (
                  <tr key={i} style={{ borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
                    {profile.columns.map(c => <td key={c.name} style={{ padding: "6px 10px", color: "var(--color-text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{String(row[c.name] ?? "")}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ marginTop: "1rem", fontSize: 11, color: "var(--color-text-tertiary)", textAlign: "center" }}>
          Powered by Claude · DataStory skill
        </div>
      </div>
    );
  }
  return null;
}
