import { fitWithin } from "@/lib/expenses/bill";

/** Phone photos are often several MB. Shrink a big JPEG or PNG in the browser (longest side 1600 px, JPEG) so it fits the 1 MB limit. If anything goes wrong the original is sent and the server's own limit decides. PDFs are never changed. */
export async function prepareBillFile(file: File): Promise<File> {
  if (!/^image\/(jpeg|png)$/.test(file.type) || file.size <= 300 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = fitWithin(bitmap.width, bitmap.height, 1600);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#ffffff"; // a PNG with a see-through background would turn black as a JPEG
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    const base = file.name.replace(/\.[^.]+$/, "") || "bill";
    return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

/** Sends one bill for an existing expense. Returns an error message, or null on success. */
export async function uploadBill(expenseId: string, file: File): Promise<string | null> {
  try {
    const prepared = await prepareBillFile(file);
    const form = new FormData();
    form.append("bill", prepared);
    const res = await fetch(`/api/expenses/${expenseId}/bill`, { method: "POST", body: form });
    if (res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.error ?? "Could not attach the bill. Please try again.";
  } catch {
    return "Network problem. Please try again.";
  }
}
