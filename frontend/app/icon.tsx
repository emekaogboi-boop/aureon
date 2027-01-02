import { ImageResponse } from "next/og";
import AureonLogo from "@/src/components/AureonLogo";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%" }}>
      <AureonLogo className="" size={512} />
    </div>,
    size
  );
}
