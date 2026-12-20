import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Aureon — Multi-Asset Execution & Telemetry",
    short_name: "Aureon",
    description: "Deterministic multi-asset quantitative execution engine and live MT5 telemetry.",
    start_url: "/bot",
    display: "standalone",
    background_color: "#F8FAFC",
    theme_color: "#0B1F3A",
  };
}