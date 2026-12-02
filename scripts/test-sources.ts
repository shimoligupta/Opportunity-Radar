import { config } from "dotenv";
import path from "path";
import { TRUSTED_SOURCES } from "../config/sources";
import { tinyfishFetchBatch, FriendlyApiError } from "../src/lib/tinyfish";

config({ path: path.resolve(process.cwd(), ".env.local") });
config({ path: path.resolve(process.cwd(), ".env") });

interface TestRow {
  name: string;
  status: string;
  chars: number;
  preview: string;
}

function padRight(str: string, width: number): string {
  if (str.length >= width) return str.slice(0, width - 1) + " ";
  return str + " ".repeat(width - str.length);
}

async function main() {
  if (!process.env.TINYFISH_API_KEY) {
    console.error("Missing TINYFISH_API_KEY. Please add it to .env.local and re-run.");
    process.exit(1);
  }

  console.log(`\nTesting ${TRUSTED_SOURCES.length} trusted sources via TinyFish Fetch...\n`);

  const urls = TRUSTED_SOURCES.map((s) => s.url);

  try {
    const { results, errors } = await tinyfishFetchBatch(urls, { bypassCache: true });

    const pageByUrl = new Map(results.map((r) => [r.url, r]));
    const errByUrl = new Map(errors.map((e) => [e.url, e.error]));

    const rows: TestRow[] = TRUSTED_SOURCES.map((src) => {
      const page = pageByUrl.get(src.url);
      const err = errByUrl.get(src.url);

      if (err || !page) {
        return {
          name: src.name,
          status: "FAILED",
          chars: 0,
          preview: (err || "No response").replace(/\s+/g, " ").slice(0, 120),
        };
      }

      const cleanText = page.text.replace(/\s+/g, " ").trim();
      const chars = page.text.length;
      const status = chars >= 500 ? "OK" : "THIN";

      return {
        name: src.name,
        status,
        chars,
        preview: cleanText.slice(0, 120),
      };
    });

    const colName = 32;
    const colStatus = 8;
    const colChars = 9;
    console.log(
      padRight("SOURCE", colName) +
        padRight("STATUS", colStatus) +
        padRight("CHARS", colChars) +
        "FIRST 120 CHARS"
    );
    console.log("-".repeat(110));

    for (const row of rows) {
      console.log(
        padRight(row.name, colName) +
          padRight(row.status, colStatus) +
          padRight(String(row.chars), colChars) +
          row.preview
      );
    }

    const okCount = rows.filter((r) => r.status === "OK").length;
    const thinCount = rows.filter((r) => r.status === "THIN").length;
    const failedCount = rows.filter((r) => r.status === "FAILED").length;
    console.log(
      `\nSummary: ${okCount} OK, ${thinCount} THIN (<500 chars), ${failedCount} FAILED.\n`
    );
  } catch (err) {
    if (err instanceof FriendlyApiError) {
      console.error(`Error: ${err.friendlyMessage} (${err.message})`);
    } else {
      console.error("Unexpected error running test:sources:", err);
    }
    process.exit(1);
  }
}

main();
