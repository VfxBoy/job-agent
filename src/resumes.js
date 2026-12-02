import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";

// Reads every resume in the resumes/ folder. The file name becomes the label,
// e.g. "VFX Producer.pdf" -> "VFX Producer".
export async function loadResumes(dir) {
  let files = [];
  try {
    files = await fs.readdir(dir);
  } catch {
    throw new Error(`Resume folder not found: ${dir}`);
  }

  const resumes = [];
  for (const file of files.sort()) {
    const ext = path.extname(file).toLowerCase();
    const full = path.join(dir, file);
    let text = "";
    if (ext === ".pdf") {
      const doc = await getDocumentProxy(new Uint8Array(await fs.readFile(full)));
      text = (await extractText(doc, { mergePages: true })).text;
    }
    else if (ext === ".docx") text = (await mammoth.extractRawText({ path: full })).value;
    else if (ext === ".txt" || ext === ".md") {
      if (file.toLowerCase() === "readme.md") continue;
      text = await fs.readFile(full, "utf8");
    } else continue;

    text = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) {
      console.warn(`  ! ${file} has no readable text (scanned image PDF?). Skipping.`);
      continue;
    }
    resumes.push({
      label: path.basename(file, ext).replace(/[_-]+/g, " ").trim(),
      file,
      text,
      hash: crypto.createHash("sha256").update(text).digest("hex").slice(0, 16),
    });
  }

  if (!resumes.length) {
    throw new Error(`No resumes found in ${dir}. Add PDF, DOCX or TXT files (e.g. "VFX Producer.pdf").`);
  }
  return resumes;
}
