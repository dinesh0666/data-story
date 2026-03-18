#!/usr/bin/env node
/**
 * DataStory — Report Generator
 * Takes a JSON file (profile + narrative) and outputs a polished .docx report.
 * Usage: node generate_report.js <input.json> [output.docx]
 */

const fs = require("fs");
const path = require("path");

const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  HeadingLevel, AlignmentType, BorderStyle, WidthType, ShadingType,
  LevelFormat, PageNumber, PageOrientation,
} = require("docx");

const inputPath = process.argv[2];
if (!inputPath) {
  console.error("Usage: node generate_report.js <input.json> [output.docx]");
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(inputPath, "utf8"));
const { profile, narrative, filename } = data;

const outputPath = process.argv[3] || `datastory_${path.basename(filename || "report", path.extname(filename || ""))}.docx`;

// ── Helpers ──────────────────────────────────────────────────────────────────

const BLUE = "1E5FA6";
const LIGHT_BLUE = "D6E4F0";
const AMBER_BG = "FFF3CD";
const AMBER_BORDER = "FFCA28";
const GRAY_BG = "F5F5F5";
const BORDER_COLOR = "CCCCCC";

const border = (color = BORDER_COLOR) => ({ style: BorderStyle.SINGLE, size: 1, color });
const cellBorders = (color) => ({ top: border(color), bottom: border(color), left: border(color), right: border(color) });

function heading1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text, bold: true, size: 32, color: BLUE })],
    spacing: { before: 300, after: 160 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: BLUE, space: 4 } },
  });
}

function heading2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [new TextRun({ text, bold: true, size: 26 })],
    spacing: { before: 200, after: 100 },
  });
}

function para(text, opts = {}) {
  return new Paragraph({
    children: [new TextRun({ text, size: opts.size || 22, color: opts.color, bold: opts.bold })],
    spacing: { after: opts.spacingAfter || 120 },
    alignment: opts.align || AlignmentType.LEFT,
  });
}

function divider() {
  return new Paragraph({
    border: { bottom: { style: BorderStyle.SINGLE, size: 3, color: BORDER_COLOR } },
    spacing: { after: 160 },
    children: [],
  });
}

function calloutBox(text, bgColor = LIGHT_BLUE) {
  return new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [9360],
    rows: [new TableRow({
      children: [new TableCell({
        borders: cellBorders(BLUE),
        width: { size: 9360, type: WidthType.DXA },
        shading: { fill: bgColor, type: ShadingType.CLEAR },
        margins: { top: 160, bottom: 160, left: 200, right: 200 },
        children: [new Paragraph({ children: [new TextRun({ text, size: 22, italics: true })] })],
      })],
    })],
  });
}

function statsTable(stats) {
  // stats = [[label, value], ...]
  const half = Math.ceil(stats.length / 2);
  const rows = [];
  for (let i = 0; i < half; i++) {
    const left = stats[i];
    const right = stats[i + half] || ["", ""];
    rows.push(new TableRow({
      children: [left, right].flatMap(([label, value]) => [
        new TableCell({
          borders: cellBorders(BORDER_COLOR),
          width: { size: 2340, type: WidthType.DXA },
          shading: { fill: GRAY_BG, type: ShadingType.CLEAR },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          children: [new Paragraph({ children: [new TextRun({ text: label, bold: true, size: 20, color: "666666" })] })],
        }),
        new TableCell({
          borders: cellBorders(BORDER_COLOR),
          width: { size: 2340, type: WidthType.DXA },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          children: [new Paragraph({ children: [new TextRun({ text: String(value), size: 20 })] })],
        }),
      ]),
    }));
  }
  return new Table({ width: { size: 9360, type: WidthType.DXA }, columnWidths: [2340, 2340, 2340, 2340], rows });
}

function columnProfileTable(columns) {
  const headerRow = new TableRow({
    children: ["Column", "Type", "Nulls", "Key Stats / Top Values", "Outliers"].map((h, i) => {
      const widths = [2200, 900, 900, 4060, 900];
      return new TableCell({
        borders: cellBorders(BLUE),
        width: { size: widths[i], type: WidthType.DXA },
        shading: { fill: BLUE, type: ShadingType.CLEAR },
        margins: { top: 80, bottom: 80, left: 120, right: 120 },
        children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 18, color: "FFFFFF" })] })],
      });
    }),
  });

  const dataRows = columns.map((col, idx) => {
    const bg = idx % 2 === 0 ? "FFFFFF" : GRAY_BG;
    let stats = "";
    if (col.kind === "numeric") {
      stats = `min: ${col.min} · mean: ${col.mean} · max: ${col.max} · σ: ${col.std}`;
    } else if (col.kind === "categorical" && col.top_values) {
      stats = Object.entries(col.top_values).slice(0, 3).map(([k, v]) => `${k} (${v})`).join(", ");
    } else if (col.kind === "datetime") {
      stats = `${col.min} → ${col.max}`;
    }
    const nullStr = `${col.null_pct}% (${col.null_count})`;
    const outStr = col.outlier_count != null ? String(col.outlier_count) : "—";

    return new TableRow({
      children: [col.name, col.kind || col.dtype, nullStr, stats, outStr].map((text, i) => {
        const widths = [2200, 900, 900, 4060, 900];
        return new TableCell({
          borders: cellBorders(BORDER_COLOR),
          width: { size: widths[i], type: WidthType.DXA },
          shading: { fill: bg, type: ShadingType.CLEAR },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          children: [new Paragraph({ children: [new TextRun({ text, size: 18 })] })],
        });
      }),
    });
  });

  return new Table({ width: { size: 9360, type: WidthType.DXA }, columnWidths: [2200, 900, 900, 4060, 900], rows: [headerRow, ...dataRows] });
}

function sampleDataTable(columns, sampleRows) {
  const colNames = columns.map(c => c.name);
  const colWidth = Math.floor(9360 / Math.min(colNames.length, 6));
  const displayCols = colNames.slice(0, 6);
  const colWidths = displayCols.map(() => colWidth);

  const headerRow = new TableRow({
    children: displayCols.map(h => new TableCell({
      borders: cellBorders(BLUE),
      width: { size: colWidth, type: WidthType.DXA },
      shading: { fill: BLUE, type: ShadingType.CLEAR },
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 16, color: "FFFFFF" })] })],
    })),
  });

  const dataRows = sampleRows.map((row, idx) => new TableRow({
    children: displayCols.map(col => new TableCell({
      borders: cellBorders(BORDER_COLOR),
      width: { size: colWidth, type: WidthType.DXA },
      shading: { fill: idx % 2 === 0 ? "FFFFFF" : GRAY_BG, type: ShadingType.CLEAR },
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      children: [new Paragraph({ children: [new TextRun({ text: String(row[col] ?? ""), size: 16 })] })],
    })),
  }));

  return new Table({ width: { size: 9360, type: WidthType.DXA }, columnWidths: colWidths, rows: [headerRow, ...dataRows] });
}

// ── Build Document ────────────────────────────────────────────────────────────

const numericCols = profile.columns.filter(c => c.kind === "numeric").length;
const catCols = profile.columns.filter(c => c.kind === "categorical").length;
const highNullCols = profile.columns.filter(c => c.null_pct > 20);

const children = [
  // ── Cover ──
  new Paragraph({ children: [new TextRun({ text: "DataStory", bold: true, size: 56, color: BLUE })], spacing: { before: 0, after: 80 } }),
  new Paragraph({ children: [new TextRun({ text: "Auto Data Profiler + Narrative Report", size: 28, color: "555555" })], spacing: { after: 80 } }),
  new Paragraph({ children: [new TextRun({ text: `File: ${filename || "dataset"}`, size: 20, color: "888888" })], spacing: { after: 60 } }),
  new Paragraph({ children: [new TextRun({ text: `Generated: ${new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}`, size: 20, color: "888888" })], spacing: { after: 200 } }),
  divider(),

  // ── Executive Summary ──
  heading1("Executive Summary"),
  calloutBox(narrative.executive_summary, LIGHT_BLUE),
  new Paragraph({ children: [], spacing: { after: 120 } }),
  para(narrative.dataset_overview, { color: "333333" }),
  new Paragraph({ children: [], spacing: { after: 120 } }),

  // ── Dataset Overview ──
  heading1("Dataset Overview"),
  statsTable([
    ["Rows", profile.shape.rows.toLocaleString()],
    ["Columns", profile.shape.columns],
    ["Missing Cells", `${profile.missing_summary.missing_pct}%`],
    ["Total Missing", profile.missing_summary.total_missing.toLocaleString()],
    ["Numeric Columns", numericCols],
    ["Categorical Columns", catCols],
  ]),
  new Paragraph({ children: [], spacing: { after: 200 } }),

  // ── Key Findings ──
  heading1("Key Findings"),
  ...narrative.key_findings.map((f, i) => new Paragraph({
    numbering: { reference: "findings", level: 0 },
    children: [new TextRun({ text: f, size: 22 })],
    spacing: { after: 80 },
  })),
  new Paragraph({ children: [], spacing: { after: 120 } }),

  // ── Anomalies ──
  ...(narrative.anomalies?.length > 0 || highNullCols.length > 0 ? [
    heading1("Anomalies & Concerns"),
    calloutBox(
      [
        ...narrative.anomalies,
        ...highNullCols.map(c => `Column "${c.name}" has ${c.null_pct}% missing values — consider imputation or exclusion.`),
      ].map((a, i) => `${i + 1}. ${a}`).join("\n"),
      AMBER_BG
    ),
    new Paragraph({ children: [], spacing: { after: 200 } }),
  ] : []),

  // ── Column Profiles ──
  heading1("Column Profiles"),
  columnProfileTable(profile.columns),
  new Paragraph({ children: [], spacing: { after: 200 } }),

  // ── Column Insights ──
  ...(narrative.column_insights?.length > 0 ? [
    heading1("Column Insights"),
    ...narrative.column_insights.map(ci => new Paragraph({
      children: [
        new TextRun({ text: `${ci.column}: `, bold: true, size: 22, color: BLUE }),
        new TextRun({ text: ci.insight, size: 22 }),
      ],
      spacing: { after: 100 },
      bullet: { level: 0 },
    })),
    new Paragraph({ children: [], spacing: { after: 120 } }),
  ] : []),

  // ── Data Quality ──
  heading1("Data Quality Assessment"),
  new Paragraph({
    children: [
      new TextRun({ text: `Quality Score: `, bold: true, size: 24 }),
      new TextRun({ text: `${narrative.data_quality_score}/100 — ${narrative.data_quality_label}`, size: 24, bold: true, color: narrative.data_quality_score >= 80 ? "1A7A3E" : narrative.data_quality_score >= 60 ? "B45309" : "B91C1C" }),
    ],
    spacing: { after: 120 },
  }),
  para(narrative.data_quality_assessment),
  new Paragraph({ children: [], spacing: { after: 120 } }),

  // ── Next Steps ──
  heading1("Recommended Next Steps"),
  ...narrative.recommended_next_steps.map((s) => new Paragraph({
    numbering: { reference: "steps", level: 0 },
    children: [new TextRun({ text: s, size: 22 })],
    spacing: { after: 80 },
  })),
  new Paragraph({ children: [], spacing: { after: 200 } }),

  // ── Appendix ──
  heading1("Appendix: Sample Data (first 5 rows)"),
  sampleDataTable(profile.columns, profile.sample_rows),
];

const doc = new Document({
  numbering: {
    config: [
      { reference: "findings", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
      { reference: "steps", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
    ],
  },
  styles: {
    default: { document: { run: { font: "Arial", size: 22 } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { size: 32, bold: true, font: "Arial" }, paragraph: { spacing: { before: 240, after: 160 }, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { size: 26, bold: true, font: "Arial" }, paragraph: { spacing: { before: 180, after: 100 }, outlineLevel: 1 } },
    ],
  },
  sections: [{
    properties: {
      page: {
        size: { width: 12240, height: 15840 },
        margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
      },
    },
    children,
  }],
});

Packer.toBuffer(doc).then(buffer => {
  fs.writeFileSync(outputPath, buffer);
  console.log(`✅ Report saved: ${outputPath}`);
});
