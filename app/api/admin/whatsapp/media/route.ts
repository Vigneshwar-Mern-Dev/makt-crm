import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { requireOrgApiRole } from "@/app/lib/org-session";

export const dynamic = "force-dynamic";

const MAX_BYTES = 20 * 1024 * 1024; // 20 MB

const MEDIA_TARGETS: Record<string, { filename: string; ext: string; mimePrefix: string }> = {
  brochure: { filename: "brochure.pdf", ext: ".pdf", mimePrefix: "application/pdf" },
  video: { filename: "intro.mp4", ext: ".mp4", mimePrefix: "video/mp4" },
};

export async function POST(req: NextRequest) {
  try {
    const { org } = await requireOrgApiRole("ADMIN");

    const formData = await req.formData();
    const kind = String(formData.get("kind") || "").trim();
    const target = MEDIA_TARGETS[kind];
    if (!target) {
      return NextResponse.json({ error: "Invalid media type." }, { status: 400 });
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
    }

    if (file.size === 0) {
      return NextResponse.json({ error: "Uploaded file is empty." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "File exceeds 20 MB limit." }, { status: 400 });
    }

    const lowerName = file.name.toLowerCase();
    const isValidExt = lowerName.endsWith(target.ext);
    const isValidMime = !file.type || file.type.startsWith(target.mimePrefix);
    if (!isValidExt && !isValidMime) {
      return NextResponse.json(
        { error: `Please upload a valid ${target.ext.toUpperCase()} file.` },
        { status: 400 },
      );
    }

    const mediaDir = path.join(process.cwd(), "public", "media", org.id);
    fs.mkdirSync(mediaDir, { recursive: true });
    const destPath = path.join(mediaDir, target.filename);
    const buffer = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(destPath, buffer);

    return NextResponse.json({
      ok: true,
      kind,
      filename: target.filename,
      sizeBytes: buffer.length,
      url: `/media/${org.id}/${target.filename}`,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[whatsapp-media] Upload failed:", err);
    return NextResponse.json({ error: "Upload failed." }, { status: 500 });
  }
}
