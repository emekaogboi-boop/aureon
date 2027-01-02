import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Aureon — Multi-Asset Execution & Telemetry",
    short_name: "Aureon",
    description: "Account-scoped trading workspace for execution monitoring, research and trade analysis.",
    start_url: "/bot",
    display: "standalone",
    background_color: "#070E1A",
    theme_color: "#091B2C",
    icons: [{ src: "/aureon-icon.png", sizes: "512x512", type: "image/png", purpose: "any" }],
  };
}
