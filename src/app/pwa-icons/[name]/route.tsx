import { ImageResponse } from "next/og";
import { PWA_GRADIENT, PWA_ICONS } from "@/lib/pwa";

/**
 * The app icons, drawn at build time as PNG files: the same "Q" on the indigo-violet gradient as the logo tile, so the
 * icon always matches the brand and no image files are kept in the repository.
 */
export function generateStaticParams() {
  return PWA_ICONS.map((i) => ({ name: i.name }));
}

export async function GET(_request: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const icon = PWA_ICONS.find((i) => i.name === name);
  if (!icon) return new Response("Not found", { status: 404 });
  const { size, kind } = icon;
  // Maskable icons keep the letter inside the central 60% (Android may crop to a circle). Rounded tiles carry their own corners.
  const letter = Math.round(size * (kind === "any" ? 0.62 : 0.5));
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#ffffff",
          fontSize: letter,
          fontWeight: 700,
          backgroundImage: `linear-gradient(135deg, ${PWA_GRADIENT[0]}, ${PWA_GRADIENT[1]})`,
          borderRadius: kind === "any" ? Math.round(size * 0.22) : 0,
        }}
      >
        Q
      </div>
    ),
    { width: size, height: size },
  );
}
