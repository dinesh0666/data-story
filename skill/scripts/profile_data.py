#!/usr/bin/env python3
"""
DataStory — Data Profiler
Profiles a CSV or Excel file and outputs a JSON statistical summary.
Usage: python profile_data.py <filepath> [--max-rows 10000]
"""

import sys
import json
import argparse
import numpy as np

def profile(filepath, max_rows=None):
    try:
        import pandas as pd
    except ImportError:
        print(json.dumps({"error": "pandas not installed. Run: pip install pandas openpyxl"}))
        sys.exit(1)

    # Load file
    try:
        if filepath.endswith(".csv"):
            df = pd.read_csv(filepath, encoding="utf-8")
        elif filepath.endswith((".xlsx", ".xls")):
            df = pd.read_excel(filepath)
        else:
            # Try CSV as fallback
            df = pd.read_csv(filepath)
    except UnicodeDecodeError:
        df = pd.read_csv(filepath, encoding="latin-1")

    if max_rows and len(df) > max_rows:
        df = df.sample(max_rows, random_state=42)
        sampled = True
    else:
        sampled = False

    rows, cols = df.shape
    col_profiles = []

    for col in df.columns:
        series = df[col]
        null_count = int(series.isnull().sum())
        non_null = series.dropna()
        unique_count = int(series.nunique())

        info = {
            "name": col,
            "dtype": str(series.dtype),
            "null_count": null_count,
            "null_pct": round(null_count / rows * 100, 1) if rows > 0 else 0,
            "unique_count": unique_count,
        }

        nums = pd.to_numeric(non_null, errors="coerce").dropna()
        is_numeric = len(nums) > len(non_null) * 0.8 and len(non_null) > 0

        if is_numeric and len(nums) > 0:
            q1 = float(nums.quantile(0.25))
            q3 = float(nums.quantile(0.75))
            iqr = q3 - q1
            outliers = int(((nums < q1 - 1.5 * iqr) | (nums > q3 + 1.5 * iqr)).sum())
            info.update({
                "kind": "numeric",
                "min": round(float(nums.min()), 4),
                "max": round(float(nums.max()), 4),
                "mean": round(float(nums.mean()), 4),
                "median": round(float(nums.median()), 4),
                "std": round(float(nums.std()), 4),
                "q1": round(q1, 4),
                "q3": round(q3, 4),
                "outlier_count": outliers,
            })
        elif pd.api.types.is_datetime64_any_dtype(series):
            info.update({
                "kind": "datetime",
                "min": str(series.min()),
                "max": str(series.max()),
                "range_days": int((series.max() - series.min()).days) if series.notna().any() else 0,
            })
        else:
            top_values = {str(k): int(v) for k, v in series.value_counts().head(5).items()}
            info.update({
                "kind": "categorical",
                "top_values": top_values,
            })

        col_profiles.append(info)

    total_cells = rows * cols
    total_missing = sum(c["null_count"] for c in col_profiles)

    result = {
        "file": filepath,
        "sampled": sampled,
        "shape": {"rows": rows, "columns": cols},
        "missing_summary": {
            "total_missing": total_missing,
            "total_cells": total_cells,
            "missing_pct": round(total_missing / total_cells * 100, 1) if total_cells > 0 else 0,
        },
        "columns": col_profiles,
        "sample_rows": df.head(5).fillna("").astype(str).to_dict(orient="records"),
    }

    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Profile a CSV or Excel file")
    parser.add_argument("filepath", help="Path to CSV or Excel file")
    parser.add_argument("--max-rows", type=int, default=10000, help="Max rows to profile (default: 10000)")
    args = parser.parse_args()

    profile_result = profile(args.filepath, max_rows=args.max_rows)
    print(json.dumps(profile_result, default=str, ensure_ascii=False))
