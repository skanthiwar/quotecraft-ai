/** The sender's logo at the top of a client-facing page. Shown only when they have one; the image comes from a route tied to the page's own link. */
export function PublicLogo({ src, name }: { src: string | null; name: string }) {
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- token-protected image; next/image's optimiser cannot fetch it
    <img src={src} alt={`${name} logo`} className="mb-3 max-h-14 max-w-[60%] object-contain object-left" />
  );
}
