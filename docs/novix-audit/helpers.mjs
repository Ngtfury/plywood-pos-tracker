import assert from "node:assert/strict";
import fs from "node:fs";
import {
  parseBankStatementCsv,
  parseBankDate,
  parseBankAmount,
} from "../../src/lib/banking/bankCsvParser.ts";
import {
  numberToIndianWords,
  computeNextVoucherNumber,
  formatVoucherReference,
  parseVoucherReference,
} from "../../src/lib/db/erp.ts";
import { readPages } from "../../src/lib/db/pages.ts";
import { dayBoundary, localDay } from "../../src/lib/dates.ts";
import { MASTER_SCHEMA_SQL } from "../../src/lib/db/masterSchemaSql.ts";
assert.equal(
  MASTER_SCHEMA_SQL.trim(),
  fs.readFileSync("supabase.sql", "utf8").replaceAll("\r", "").trim(),
);
const parse = (line) =>
  parseBankStatementCsv("Date,Description,Debit,Credit,Balance\n" + line);
const valid = parse("11/11/2026,O'Brien,10,0,-15");
assert.equal(valid.rows[0].particulars, "O'Brien");
assert.equal(valid.rows[0].balance, -15);
for (const line of [
  "31/02/2026,shop,10,0,-15",
  "11/11/2026,Test,10,15,25",
  "11/11/2026,Test,123.4.5,0,25",
])
  assert.equal(parse(line).skippedRows, 1);
assert.equal(parseBankDate("2026-13-40junk"), null);
assert.equal(parseBankDate("29/02/2024"), "2024-02-29");
assert.equal(parseBankAmount("₹ 1,25,000.50 Dr"), 125000.5);
assert.equal(numberToIndianWords(1000000000), "INR One Hundred Crore Only");
assert.equal(
  computeNextVoucherNumber("SAL", [{ voucher_number: "SAL-2025-0099" }], 2026),
  "SAL-2026-0001",
);
const meta = {
  saleType: "local",
  targetEntityId: "b",
  targetEntityName: "Factory",
  eInvoice: { irn: "TEST", hsnCode: "1234" },
  roundOff: 0,
  customRef: "QA",
};
assert.deepEqual(
  JSON.parse(
    JSON.stringify(parseVoucherReference(formatVoucherReference(meta))),
  ),
  meta,
);
process.env.TZ = "Asia/Kolkata";
assert.equal(localDay("2026-12-29T19:30:00Z"), "2026-12-30");
assert.equal(dayBoundary("2026-12-30"), "2026-12-29T18:30:00.000Z");
assert.equal(dayBoundary("2026-12-30", true), "2026-12-30T18:29:59.999Z");
const ids = Array.from({ length: 1345 }, (_, id) => ({ id }));
const query = {
  order() {
    return this;
  },
  range(start, end) {
    return { data: ids.slice(start, Math.min(end + 1, start + 45)) };
  },
};
assert.deepEqual((await readPages(query)).data, ids);
assert.deepEqual((await readPages(query, 53)).data, ids.slice(0, 53));
await assert.rejects(
  readPages({ ...query, range: () => ({ error: { message: "offline" } }) }),
  /offline/,
);
console.log(
  "PASS schema sync, bank parser, amount, reference, sequence, India dates and pagination",
);
