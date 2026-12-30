# Novix Cloud audit of main · ab8d398

**Release recommendation — hold rollout.** First restrict database permissions and verify access with a staging role. Reconcile existing balances against bank statements before relying on them. Fix allocation history and voucher edits before repairing data. Verify PDF content before sending bills.

## Test coverage

- Local main was two commits ahead of origin/main. The desktop configuration identifies Novix Cloud. No client branch or live business data was changed.
- Production TypeScript and Vite build passed. The main JS bundle was 2.05 MB before compression. Cargo test compiled successfully and ran zero Rust tests.
- npm run test:all reported 11 licensing, 31 ERP and 28 sales checks passing. The separate edit suite reported 17 passes and 10 failures. Several checks search source strings or use simulated calculations. They do not establish that a user can save or print successfully.
- Chrome rendered all 21 routed pages using the real layout and built CSS, synthetic API responses and a selected company. Tests exercised wheel scrolling, failed voucher requests, A4 generation and extracted PDF text. The harness mounts the routes independently of startup gates. It intercepts window.print and uses Chrome PDF output with print media active.
- PGlite ran supabase.sql twice in memory with test roles and the two extension installation statements omitted. The bundled master SQL matched that file after line ending normalization. Settlement tests simulated the client's paid/due update following the actual SQL posting calls. No hosted Supabase, hardware printer, native WebView2 dialog, production activation, installer, real multi-user race or historical migration upgrade was tested. The branch may contain additional defects.
- **Run** means reproduced in Chrome, PostgreSQL or Node. **Review** means the implementation shows a failure path or a risk whose occurrence depends on data or deployment. Locations are relative to the repository. P0 requires immediate attention, P1 affects core operations, P2 affects specific cases.

## Database access and financial integrity

| ID | Priority | Evidence | Finding and reproduction | Location |
|---|---|---|---|---|
| 01 | P0 | Review | The supplied schema gives anonymous clients execution rights on all public functions, including a privileged arbitrary SQL helper. Move schema changes to an administrative deployment process and restrict function grants. Live grants were not inspected. | supabase.sql 22–32, 2852–55 · src/lib/db/schemaSync.ts 402 |
| 02 | P0 | Review | Anonymous policies allow broad reading and modification of business records, including audit history. The local password screen cannot enforce database authorization. Scope policies to authenticated business membership. | supabase.sql 2675–95, 2791–93, 2852–55 |
| 03 | P0 | Run | A ₹100 bank sale paid ₹20 upfront plus an ₹80 bank receipt yields ₹180. The bank calculation counts the invoice's cumulative paid amount and the receipt. Purchase and payment use the same pattern. | supabase.sql 2144–54 · src/lib/db/accounting.ts 332–68 |
| 04 | P0 | Run | Cancel the ₹80 receipt. The original sale still has ₹100 paid and zero due. The bank calculation remains ₹100 instead of ₹20. No allocation is reversed. | supabase.sql 1532–1609 · ReceiptVoucher.tsx 211–40 |
| 05 | P0 | Review | Editing deletes the original voucher before posting the replacement, even when the snapshot read returns null. An interruption or failed restore loses the original. Successful edits also change the ID and can orphan references. Use one database transaction preserving identity. | src/lib/db/accounting.ts 374–437 |
| 06 | P1 | Run | Pay ₹40 of a ₹100 salary through bank and ₹60 in cash. The calculated bank balance moves from ₹100 to ₹60 and back to ₹100. The last method and account replace the earlier payment details. Store disbursements separately. | supabase.sql 1838–99, 2155–61 |
| 07 | P1 | Run | A trial balance for an unrelated company in 2001 returned ₹230 sales from 2026 and included cancelled receipt lines. The outer join filters journal headers while still summing unmatched lines. This affects the SQL function. No current UI caller was found. | supabase.sql 2013–45 |
| 08 | P1 | Run | Cancel a sale's generated journal directly. The journal becomes cancelled while the sale stays posted. The journal screen exposes cancellation on posted rows. Protect linked journals. | supabase.sql 1675–1710 · src/pages/journal/Journal.tsx 565–90 |
| 09 | P1 | Review | Receipt and payment edits update only the voucher. They reset the target and TDS input, skip reallocation and leave prior TDS journals unchanged. Changing ₹80 to ₹50 leaves the original settlement in place. | src/pages/vouchers/ReceiptVoucher.tsx 119–130, 211–55 · PaymentVoucher.tsx 209–45 |
| 10 | P1 | Review | Posting, settlement and TDS use separate writes. A settlement error can be logged as a warning after a successful receipt. Two simultaneous payments can overwrite each other because both read the previous paid amount. | src/lib/db/accounting.ts 332–68 · ReceiptVoucher.tsx 211–55 |
| 11 | P1 | Review | A targeted payment exceeding the due amount is capped on the bill while the full payment is posted. The excess has no explicit unapplied allocation. | src/lib/db/accounting.ts 349–59 · src/lib/db/queries.ts 739–55 |
| 12 | P1 | Review | FIFO credit settlement searches the party's bills across companies. A receipt for one branch can settle another branch's older bill. | src/lib/db/queries.ts 672–733 |
| 13 | P1 | Review | A FIFO payment split across bills keeps only the first linked IDs. Deleting that payment subtracts the entire amount from each recorded target and leaves other allocations paid. | src/lib/db/queries.ts 778–843, 990–1035 |
| 14 | P1 | Review | Unified statements record a fully paid sale at full debit without a matching upfront payment credit. Conversely, a FIFO receipt can appear both as a voucher and as a credit payment. Compare the running statement with balance due. | src/lib/db/queries.ts 1156–1236 · ReceiptVoucher.tsx 214–38 |
| 15 | P1 | Run | PostgreSQL accepted two posted sales with the same company and voucher number. The client reads only the latest 100 and proposes 0001 on lookup error. Concurrent users can receive the same number. | supabase.sql 275–95, 1257 · src/lib/db/accounting.ts 192–230 |
| 16 | P2 | Run | With only SAL-2025-0099 present, requesting a 2026 sequence returned SAL-2025-0100. The custom-number fallback treats last year's standard prefix as custom. | src/lib/db/erp.ts 336–78 |
| 17 | P1 | Run | A transport expense posts to miscellaneous even when the line specifies acc_transport. Editing also selects the first category regardless of the original. | supabase.sql 1516 · src/pages/vouchers/ExpenseVoucher.tsx 89–96, 116–56 |
| 18 | P1 | Review | Bank expenses always send a null bank ID. They hit the general bank journal but cannot reduce a specific account balance. | ExpenseVoucher.tsx 136–37, 427 · supabase.sql 2151 |
| 19 | P2 | Run | Direct reads of stored current_balance returned zero after posting while the calculation returned a nonzero amount. The normal bank listing refreshes it, leaving stale values between refreshes. | supabase.sql 1521–27, 2166–2216 |
| 20 | P1 | Review | The bank fallback silently uses partial totals when flow queries fail. It selects computed amounts whenever any bank exists, even after the catch promising stored balances. | src/lib/db/accounting.ts 731–93 |

For database hardening, see the Supabase guides on [function permissions](https://supabase.com/docs/guides/database/functions) and [row level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Printing, invoices and scrolling

| ID | Priority | Evidence | Finding and reproduction | Location |
|---|---|---|---|---|
| 21 | P1 | Run | Print 80 sales lines through the header. One A4 page contains 38 item labels, rows 22–59. Purchase has 39 of 80 and Sales Register has 33 of 80. The fixed flex wrapper remains in print layout. The expected data-radix-portal selector matched zero nodes. | src/components/ui/dialog.tsx 34–49 · src/index.css 112–55 |
| 22 | P1 | Run | The sales footer Print Invoice button bypasses the helper. Its PDF contains the sidebar and 17 of 80 items. Even a one-line invoice includes app navigation through this button. | src/pages/vouchers/SalesVoucher.tsx 2063, 2464 |
| 23 | P1 | Run | Print Daybook with 80 entries produced a single page with navigation and only four voucher IDs. Labour Charge Sheet also uses the same direct print call and needs separate verification. | src/pages/reports/Reports.tsx 446 · src/components/layout/Layout.tsx 223–27 · LabourChargeSheet.tsx 238 |
| 24 | P1 | Run | Simulate both voucher fetch attempts failing. Sales and purchase previews remain on Loading with print controls active because a null result is rendered as loading. | src/lib/db/accounting.ts 136–42 · SalesVoucher.tsx 760–64, 2072 · PurchaseVoucher.tsx 424–34, 1300 onward |
| 25 | P1 | Review | If only the fallback line request fails, the header is returned with an empty list. A valid total can be printed or edited without its items. The primary join also lacks explicit line ordering. | src/lib/db/accounting.ts 107–63 |
| 26 | P0 | Run | With no bank selected, the invoice displayed an unrelated hard-coded bank, account number, branch and IFSC. Partial details can mix configured and default values. Suppress missing payment details entirely. | SalesVoucher.tsx 2441–44 |
| 27 | P1 | Run | With seller GSTIN and address absent the invoice substitutes different hard-coded seller identities in its banner and body. The e-invoice QR area is placeholder text. | SalesVoucher.tsx 2080–2124 |
| 28 | P1 | Run | A zero-tax sale shows 9% CGST and 9% SGST in the HSN breakdown. Zero falls through to 18. The breakdown also forces an equal split for unequal manual rates. | SalesVoucher.tsx 2366–2407 |
| 29 | P1 | Run | Saving local-sale metadata drops sale type and destination company. Reading existing JSON also drops both. The Local Sales filter defaults such records to normal and edit cannot restore the target. | src/lib/db/erp.ts 290–328 · SalesVoucher.tsx 552–55, 659 |
| 30 | P1 | Run | IRN, acknowledgement, terms and HSN disappear during voucher reference serialization and parsing. Reprints use defaults. | src/lib/db/erp.ts 290–328 · SalesVoucher.tsx 565–71, 2079–2108 |
| 31 | P2 | Run | A zero round-off is discarded. Reopening a whole-rupee bill switches auto-rounding off, changing later edits with fractional totals. | src/lib/db/erp.ts 310–28 · SalesVoucher.tsx 661 · PurchaseVoucher.tsx setAutoRoundOff |
| 32 | P1 | Review | A manual ₹100.40 zero-tax sale rounded to ₹100 prints a ₹100 item against a ₹100.40 subtotal because its line embeds rounding and the invoice separately shows round-off. | SalesVoucher.tsx 541–45, 2258, 2370 |
| 33 | P2 | Review | Independent line-tax rounding can disagree with the header. Three ₹1 items with ₹0.10 total tax each receive ₹0.03, losing ₹0.01. | SalesVoucher.tsx 510–28 |
| 34 | P2 | Run | ₹100 crore renders as “INR undefined Crore Only” in amount words. | src/lib/db/erp.ts 380–425 |
| 35 | P1 | Run | New Production Batch is 893 px tall. After wheel scrolling, submit ends at y=876 even at 1366×768. Neither the dialog nor its parent scrolled. | src/pages/production/Production.tsx 668 · src/components/ui/dialog.tsx 34–49 |
| 36 | P1 | Run | Add Credit submit ends at y=726 on a 600 px screen. At 480 px height, Receipt ends at 573, Payment at 537 and Book Salary at 497. All had zero wheel movement. Give the dialog itself a viewport limit and vertical scrolling. | Credits.tsx 765 · ReceiptVoucher.tsx 467 · PaymentVoucher.tsx 466 · Salary.tsx 609 |

Stock Overview reached row 120 at 1024×600. Sales, purchase, transaction, product, entity and journal entry dialogs scrolled when needed. The one-item sales header print included the item and signature. A completely blank physical print was not reproduced.

## Inventory, reports and imports

| ID | Priority | Evidence | Finding and reproduction | Location |
|---|---|---|---|---|
| 37 | P1 | Run | Manual stock edits save the balance first. The subsequent movement uses manual_balance_edit, rejected by the schema's reference type check. The client ignores the returned error, leaving no stock movement. | src/lib/db/inventory.ts 331–75 · supabase.sql 245 |
| 38 | P2 | Review | A mixed correction such as +1 sheet and −5 square feet is encoded as an increase of both. Fixing the reference type alone will still give a misleading movement. | src/lib/db/inventory.ts 350–66 |
| 39 | P1 | Run | After buying 10 units at ₹10, selling one, then buying nine at ₹30, quantity is correctly 18 but average cost stays ₹10 instead of ₹20. Existing balances only update quantities. | supabase.sql 1026–63 |
| 40 | P2 | Review | Two sale lines of six each both pass preview against ten available. Stock checks do not aggregate identical items, and edit skips the client check entirely. SQL may reject the post after the edit has deleted the old voucher. | SalesVoucher.tsx 482–94 · supabase.sql 1032–54 |
| 41 | P1 | Review | The receipt and payment bill pickers load all companies' invoices and credit transactions even when the voucher list is scoped. A specific invoice from company B can be selected in company A. | ReceiptVoucher.tsx and PaymentVoucher.tsx 59–88 |
| 42 | P1 | Review | Profit reports use full voucher totals, including tax, and treat every purchase as current cost of sales. Buying stock without selling any reduces gross profit. There is no stock adjustment or posted sale cost in the calculation. | src/lib/db/accounting.ts 1221–61 · Reports.tsx 741 · supabase.sql 1424–52 |
| 43 | P1 | Review | P&L counts only fully paid salary. A partial ₹40 payment against ₹100 booked contributes zero. Standalone expense journals and quick income/expense records are also outside the calculation. | src/lib/db/accounting.ts 1221–61 |
| 44 | P1 | Review | Salary Register and its CSV use the full company salary list without the selected dates. Only the Daybook applies a salary date check. | Reports.tsx 117–19, 266–68, 1020, 1052 |
| 45 | P1 | Review | Party Account loads consolidated ledgers even under a company filter. The ledger query has no business ID parameter and the report passes ALL. | Reports.tsx 131–50 · src/lib/db/queries.ts 1070–90 |
| 46 | P2 | Review | Daybook emits both a voucher and its auto-generated journal as separate entries. The same issue affects payroll journals. These duplicate views inflate entry counts if interpreted as distinct events. | Reports.tsx 186–229, 266 · supabase.sql 1432–52 |
| 47 | P1 | Review | Unpaged reads of transactions, vouchers, journals, stock and salary can silently omit records above the API row cap. Several read errors become empty lists or zero totals, indistinguishable from no activity. | queries.ts 243–53 · accounting.ts 54–85, 446–64, 1226–56 · inventory.ts getStockBalances |
| 48 | P2 | Run | A date-only upper bound on a timestamp excludes noon on that date. The SQL probe returned zero same-day noon vouchers. The Sales screen supplies a bare end date, so time-stamped imported sales are affected. New date-only sales at midnight are included. | SalesVoucher.tsx 174–81 · accounting.ts 79–80 · supabase.sql 277 |
| 49 | P2 | Review | UTC date defaults give the previous calendar date between midnight and 05:29 in India. Reports also use UTC day boundaries for local dates. | Reports.tsx 75–80, 109–28 · SalesVoucher.tsx 114 · ReceiptVoucher.tsx 107 |
| 50 | P2 | Run | Report CSV uses encodeURI on a data URL. A description containing Order#5 truncates the download at Order, losing subsequent rows. Use a CSV Blob. | Reports.tsx 162–72 |
| 51 | P1 | Run | An unquoted bank narration containing O'Brien swallows the following CSV delimiters. A valid debit disappears from the parsed rows. | src/lib/banking/bankCsvParser.ts 113–130 |
| 52 | P1 | Run | A balance of −15 becomes +15. The unsigned debit/credit parser is reused for a signed closing balance. | bankCsvParser.ts 96–109 and balance conversion |
| 53 | P2 | Run | The parser accepts 31 February and converts 2026-13-40junk into 2026-13-40. An invalid row can reach the database. | bankCsvParser.ts 42–89 |
| 54 | P1 | Run | A row with debit 10 and credit 15 becomes OUT 10. The other amount is ignored in the derived transaction instead of flagging ambiguity. | bankCsvParser.ts row type and amount selection |
| 55 | P2 | Run | A malformed amount 123.4.5 becomes 123.4 without an error. Reject malformed amounts before importing. | bankCsvParser.ts 96–109 |
| 56 | P2 | Review | The audit sanitizer masks password and token but misses api_key, access_token and similar names. No actual credential exposure was tested. | src/lib/db/audit.ts 18–41 |

## Test maintenance

The separate edit suite failed checks for redaction, error handling, entity update scope, and UI edits in Entities, Credits, Categories, Products, Business Entities, Masters and Banking. For example, it expects SECRET_KEYS and a particular quoted entry.action expression. The implementation uses REDACTED_KEYS and params.action with a try/catch. The api_key gap is real. The other failures need behavior tests before classifying features as missing. The edit suite is absent from test:all. The sales runner also prints a stale 22-scenario success message after reporting 28.

## Reproduction

From the repository root on Windows with Node 24, installed project dependencies and Chrome. These diagnostic probes print observations, so a zero process exit does not mean a defect is fixed. The temporary packages do not modify the project manifest. Use a fresh PowerShell session for the defaults.

~~~powershell
npm.cmd run build
npm.cmd run test:all
node --experimental-strip-types src/__tests__/edit-functionality.test.ts
cargo test --offline --manifest-path src-tauri/Cargo.toml
npm.cmd install --prefix "$env:TEMP\novix-qa" playwright-core@1.66.1 pdfjs-dist@6.5.438 @electric-sql/pglite@0.6.4
$env:NODE_PATH = "$env:TEMP\novix-qa\node_modules"
node docs/novix-audit/helpers.mjs
node docs/novix-audit/novix-db.cjs
node docs/novix-audit/novix-audit.cjs
$env:REGISTERS = "1"
node docs/novix-audit/novix-audit.cjs
Remove-Item Env:REGISTERS
$env:HEIGHT = "480"
node docs/novix-audit/novix-audit.cjs
Remove-Item Env:HEIGHT
$env:FOCUS = "1"
$env:LINES = "1"
node docs/novix-audit/novix-audit.cjs
~~~

WHEEL shows dialog height, inner scroll, wrapper scroll, dialog bottom and submit bottom in pixels. NaN means no matching submit element. For release tests, require all 80 unique item labels, first and final rows, correct totals, no shell or unrelated identity, and a visible submit action at each supported size. For accounting, test partial settlement, edits, cancellation, retry and concurrent entry against the same independently calculated balances.
