from pathlib import Path
from typing import Any, Dict

from ml import FACTORY_SENSOR_COLUMNS
from ml.preprocessing import summarize_missing_values


def run_exploratory_data_analysis(df: Any, output_dir: Path) -> Dict[str, Any]:
    """
    Generate summary statistics, missingness report, correlation matrix, and
    Matplotlib diagnostic plots saved headlessly to `output_dir`.
    """
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import numpy as np

    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)

    available_sensors = [c for c in FACTORY_SENSOR_COLUMNS if c in df.columns and df[c].notna().any()]
    stats = df[available_sensors].describe().round(3).to_dict() if available_sensors else {}
    missing_pct = summarize_missing_values(df)
    corr_df = df[available_sensors].corr().round(3) if len(available_sensors) >= 2 else None

    generated_plots = []

    # 1. Sensor distributions histogram grid
    if available_sensors:
        n_cols = len(available_sensors)
        fig, axes = plt.subplots(1, n_cols, figsize=(3.6 * n_cols, 3.2))
        if n_cols == 1:
            axes = [axes]
        for ax, col in zip(axes, available_sensors):
            vals = df[col].dropna()
            ax.hist(vals, bins=24, color="#2563EB", alpha=0.85, edgecolor="#0F172A")
            ax.set_title(col, fontsize=10)
            ax.grid(alpha=0.25)
        fig.suptitle("Industrial JARVIS — Sensor Telemetry Distributions", fontsize=11)
        fig.tight_layout()
        dist_file = out_path / "sensor_distributions.png"
        fig.savefig(dist_file, dpi=140)
        plt.close(fig)
        generated_plots.append(str(dist_file))

    # 2. Pearson correlation heatmap
    if corr_df is not None and not corr_df.empty:
        fig, ax = plt.subplots(figsize=(6, 5))
        im = ax.imshow(corr_df.values, cmap="coolwarm", vmin=-1.0, vmax=1.0)
        ax.set_xticks(np.arange(len(corr_df.columns)))
        ax.set_yticks(np.arange(len(corr_df.index)))
        ax.set_xticklabels(corr_df.columns, rotation=35, ha="right", fontsize=8)
        ax.set_yticklabels(corr_df.index, fontsize=8)
        for i in range(len(corr_df.index)):
            for j in range(len(corr_df.columns)):
                ax.text(j, i, f"{corr_df.values[i, j]:.2f}", ha="center", va="center", fontsize=8)
        fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
        ax.set_title("Sensor Feature Correlation Matrix")
        fig.tight_layout()
        corr_file = out_path / "correlation_heatmap.png"
        fig.savefig(corr_file, dpi=140)
        plt.close(fig)
        generated_plots.append(str(corr_file))

    # 3. Sample unit cycle degradation trajectory
    if "unit_id" in df.columns and "cycle" in df.columns and "temperature_c" in df.columns:
        sample_units = list(df["unit_id"].drop_duplicates().head(3))
        fig, ax = plt.subplots(figsize=(7, 3.8))
        for unit in sample_units:
            sub = df[df["unit_id"] == unit].sort_values("cycle")
            ax.plot(sub["cycle"], sub["temperature_c"], label=str(unit), linewidth=1.6)
        ax.set_title("Sample Unit Temperature Trajectory Over Operating Cycles")
        ax.set_xlabel("Operating Cycle")
        ax.set_ylabel("Temperature (C)")
        ax.legend(fontsize=8)
        ax.grid(alpha=0.25)
        fig.tight_layout()
        traj_file = out_path / "degradation_trajectory.png"
        fig.savefig(traj_file, dpi=140)
        plt.close(fig)
        generated_plots.append(str(traj_file))

    return {
        "row_count": int(len(df)),
        "unit_count": int(df["unit_id"].nunique()) if "unit_id" in df.columns else 0,
        "missing_pct": missing_pct,
        "summary_statistics": stats,
        "correlation_matrix": corr_df.to_dict() if corr_df is not None else {},
        "generated_plots": generated_plots,
    }
