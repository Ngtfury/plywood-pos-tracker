# Novix Cloud 0.1.1 · main

The [original audit](README.md) describes ab8d398 before these changes. Local release work addressed the functional findings below. Permissions and the SQL execution helper (01–02) were excluded by request. Existing database permissions remain a risk even for personal use.

## Before first launch

Back up the Supabase database before opening this version. The existing startup schema check detects new columns and attempts an automatic update using the bundled copy of supabase.sql. Do not use an older client for new postings against the upgraded database. The live database was not contacted in the release tests.

Historical payments without allocation data cannot be reliably matched to bills. Those reversals require reconciliation. The migration uses original journal entries to estimate upfront amounts when possible. Legacy payroll rows retain their recorded payment method and amount. Previously overwritten installment history, missing invoice metadata, prior stock costs and past duplicate numbers cannot be reconstructed automatically. Verify historical totals against source records. New stock costs depend on recorded purchases and production inputs.

## Findings and evidence

| Audit IDs | Changes | Verification |
|---|---|---|
| 03–05, 09–14, 41 | Preserve upfront amounts and voucher IDs. Allocate payments and TDS under row locks, store splits, reverse exact amounts and scope by company. Excess allocations fail with an on-account option. | In-memory PostgreSQL tested ₹20 + ₹80, cancellation, a failed and a successful replacement, mixed FIFO, overpayment, cross-company rejection, bulk reversal and two TDS paths. Statement presentation reviewed in code. |
| 06–08, 17–20 | Track payroll installments. Correct trial balance filtering. Protect generated journals. Store expense bank and category. Refresh bank balances on posting and cancellation. | SQL tests for mixed payment methods, protected journal, expense debit, balance refresh, unrelated trial balance and migration. Browser smoke test of expense entry. |
| 15–16 | Serialize conflicting voucher numbers per company and type. Read beyond the latest 100 vouchers. Reset standard prefixes for new years. | Duplicate rejection and year rollover tested. No concurrent hosted sessions. |
| 21–27 | Print documents in normal page flow. Use one print action, suppress the shell and unrelated bank and seller details, handle failed loads. | Chrome PDF text checks below. Hardware printing and native Windows print dialogs remain unverified. |
| 28–34 | Preserve metadata, local-sale destination and rounding preference. Use stored splits, allocate paise cumulatively, separate round-off and support larger amounts. | Reference round-trip, amount-in-words and zero-tax invoice checks. Manual unequal rates and multiple HSN groups reviewed in code. |
| 35–36 | Constrain shared dialog height and scroll within the dialog. | Mouse wheel tested at 1024×480 and 1024×600 and after resizing to 1366×768. Production, credit, receipt, payment and salary controls reached. Stock Overview reached row 120. |
| 37–40 | Record signed corrections as separate movements, reject stale counts, update weighted costs and include original quantities when editing sales. | PostgreSQL checked mixed adjustments, weighted cost, production and reversal. Multi-line quantity checks reviewed in code. |
| 42–47 | Use recorded sold cost, income before tax, accrued wages, quick and standalone entries. Filter reports and page through large result sets. | SQL profit checks and synthetic 1,345-row pagination with a 45-row server cap. Dashboard and report route smoke tests. |
| 48–50 | Use local calendar defaults and date boundaries. Download CSV as a Blob. | India midnight test and browser download containing Buyer#5 through AUDIT079. |
| 51–56 | Preserve apostrophes and signed balances. Reject invalid dates, conflicting amounts and malformed numbers. Expand log redaction. | Parser tests and edit suite. |

## Release checks

- All 21 routed screens mounted in an isolated Chrome fixture. Startup gates were excluded. No live accounts, transactions or printer jobs were used.
- Each sales print button produced 80 unique row labels across four pages. Purchase, Sales Register and Daybook each produced 80 across three pages. Single-item invoices and unavailable invoice requests were checked separately.
- Four existing suites reported 97 passing checks. The edit suite now runs with test:all. Its outdated source checks were aligned with the implemented handler names and function boundaries. These checks do not exercise every edit interactively.
- Additional Node and PGlite tests passed. The previous populated schema was upgraded through the SQL helper and the new schema reapplied. PGlite omits extension installation and uses local test roles.
- TypeScript, Vite and Cargo passed. Cargo discovered zero native tests. The bundle size and incremental compilation cache warnings did not stop the builds.

## Rerunning

Use the dependency setup and browser commands in the original audit. For this release use the following database runner in place of the historical novix-db.cjs probe, which intentionally submits invalid operations. The upgrade test needs git object ab8d398. The finance and browser runners use the temporary packages via NODE_PATH.

~~~powershell
npm.cmd run test:all
node docs/novix-audit/finance.test.cjs
cargo test --offline --manifest-path src-tauri/Cargo.toml
npm.cmd run build
node docs/novix-audit/novix-audit.cjs
~~~

## Installer verification

Windows Installer reported Novix Cloud 0.1.1 and the same upgrade code as 0.1.0. The x64 MSI payload extracted with WiX matched the compiled executable byte for byte. The MSI is unsigned. Installation, upgrade on a real workstation, and automatic updates were not tested. The bundle retry issued a warning about the already-patched bundle type marker. This app does not configure the updater plugin.

MSI SHA-256 30564E80230261E30F52E51911C9F3ABF15019AE54780F947FF3869DD69E7B79
