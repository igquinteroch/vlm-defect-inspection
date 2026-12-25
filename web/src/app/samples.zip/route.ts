import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { samples } from "@/lib/samples";

/** The sample photos in one file, made when the site is built: no second copy in the repository. */
export const dynamic = "force-static";

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data: Buffer) => {
  let c = 0xffffffff;
  for (const byte of data) c = TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** A ZIP without compression, which would not make a JPEG smaller. */
function zip(files: { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of files) {
    const path = Buffer.from(name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // version needed
    common.writeUInt16LE(0x21, 8); // 1980-01-01, the first date a ZIP can hold
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(path.length, 22);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    common.copy(entry, 6);
    entry.writeUInt32LE(offset, 42);
    parts.push(Buffer.from("PK\u0003\u0004"), common, path, data);
    directory.push(entry, path);
    offset += 30 + path.length + data.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

export async function GET() {
  const folder = join(process.cwd(), "public", "samples");
  const photos = await Promise.all(
    samples.map(async ({ name }) => ({
      name: `${name}.jpg`,
      data: await readFile(join(folder, `${name}.jpg`)),
    })),
  );
  const labels = samples.map(
    (s) => `${s.name}.jpg,${s.product_line_id},${s.true_types.join(" + ") || "good"}`,
  );
  const text = [
    "Sample boards from the VisA dataset (Zou et al., SPot-the-Difference, ECCV 2022).",
    "https://github.com/amazon-science/spot-diff",
    "License: CC BY 4.0, https://creativecommons.org/licenses/by/4.0/",
    "The photos are unchanged; only their names are new. labels.csv has the dataset's labels.",
    "",
  ];
  const archive = zip([
    ...photos,
    { name: "labels.csv", data: Buffer.from(["file,line,visa_label", ...labels, ""].join("\n")) },
    { name: "README.txt", data: Buffer.from(text.join("\n")) },
  ]);
  return new Response(new Uint8Array(archive), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="sample-boards.zip"',
    },
  });
}
