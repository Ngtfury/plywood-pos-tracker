const assert = require("node:assert/strict");
const fs = require("fs"),
  { chromium } = require("playwright-core"),
  esbuild = require("esbuild");
(async () => {
  const app = fs.readFileSync("src/App.tsx", "utf8"),
    routes = app.match(/<HashRouter>[\s\S]*?<\/HashRouter>/)[0];
  const js = esbuild.buildSync({
    stdin: {
      contents:
        app.split("function ERPApplication")[0] +
        'import {createRoot} from "react-dom/client"; createRoot(document.querySelector("#root")).render(<UserAuthProvider><LicenseProvider>' +
        routes +
        "</LicenseProvider></UserAuthProvider>)",
      resolveDir: process.cwd() + "/src",
      loader: "tsx",
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    loader: { ".png": "dataurl" },
    define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"production"' },
    alias: { "@": process.cwd() + "/src" },
  }).outputFiles[0].text;
  const css = fs.readFileSync(
    "dist/assets/" +
      fs.readdirSync("dist/assets").find((f) => f.endsWith(".css")),
    "utf8",
  );
  const b = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await b.newPage({
      viewport: { width: 1024, height: Number(process.env.HEIGHT || 600) },
      timezoneId: "Asia/Kolkata",
    });
    p.setDefaultTimeout(5000);
    p.on("pageerror", (e) => {
      process.exitCode = 1;
      console.error("ERR", e.message.slice(0, 120));
    });
    let current = "",
      fail = false;
    await p.route("**/*", (route) => {
      const u = new URL(route.request().url()),
        table = u.pathname.split("/").pop();
      if (u.hostname === "fixture.test")
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div>',
        });
      const v = {
        id: "1",
        business_entity_id: "1",
        voucher_number: "QA-001",
        voucher_date: new Date().toISOString().slice(0, 10),
        voucher_type: current.split("/")[1],
        status: "posted",
        payment_status: "unpaid",
        payment_method: "cash",
        paid_amount: 0,
        balance_due: 100 * Number(process.env.LINES || 80),
        total_amount: 100 * Number(process.env.LINES || 80),
        subtotal: 100 * Number(process.env.LINES || 80),
        tax_amount: 0,
        business_entities: { name: "Test Co" },
        entities: { name: "Buyer" },
        voucher_lines: Array.from(
          { length: Number(process.env.LINES || 80) },
          (_, i) => ({
            id: String(i),
            line_no: i + 1,
            description: "TestItem" + i,
            unit: "pcs",
            quantity: 1,
            rate: 100,
            tax_percent: 0,
            tax_amount: 0,
            line_total: 100,
          }),
        ),
      };
      const single = u.searchParams.get("id")?.startsWith("eq.");
      if (Number(u.searchParams.get("offset")) > 0)
        return route.fulfill({ json: [] });
      if (fail && table === "vouchers" && single)
        return route.fulfill({
          status: 500,
          json: { message: "test failure" },
        });
      if (process.env.REGISTERS && table === "vouchers")
        return route.fulfill({
          json: Array.from({ length: 80 }, (_, i) => ({
            ...v,
            id: String(i),
            entities: { name: "Buyer#5" },
            voucher_number: "AUDIT" + String(i).padStart(3, "0"),
            voucher_type: "sales",
            voucher_lines: [],
          })),
        });
      return route.fulfill({
        json:
          table === "vouchers" && current.startsWith("vouchers/")
            ? single
              ? v
              : [v]
            : table === "stock_balances" && current === "inventory"
              ? Array.from({ length: 120 }, (_, i) => ({
                  id: String(i),
                  business_entity_id: "1",
                  product_id: "p" + i,
                  products: {
                    name: "Stock" + i,
                    category: "other",
                    unit: "kg",
                  },
                  business_entities: { name: "Test Co" },
                  qty_sheets: 0,
                  qty_sqft: 0,
                  qty_pieces: 0,
                  qty_other: 5,
                  avg_cost: 10,
                }))
              : table === "business_entities"
                ? [
                    {
                      id: "1",
                      name: "Test Co",
                      entity_type: "company",
                      is_active: true,
                    },
                  ]
                : [],
      });
    });
    for (current of [
      "",
      ...Array.from(routes.matchAll(/path="([^/*][^"]*)"/g), (m) => m[1]),
    ]) {
      if (
        process.env.REGISTERS &&
        !["vouchers/sales", "reports"].includes(current)
      )
        continue;
      if (
        process.env.FOCUS &&
        !["inventory", "vouchers/sales", "vouchers/purchase"].includes(current)
      )
        continue;
      await p.goto("https://fixture.test/?route=" + current + "#/" + current);
      await p.evaluate(() => {
        localStorage.setItem(
          "plywood-erp-store",
          JSON.stringify({
            state: { selectedBusinessEntityId: "1" },
            version: 0,
          }),
        );
        localStorage.plywood_supabase_url = "https://demo.supabase.co";
        localStorage.plywood_supabase_anon_key = "dummy";
        localStorage.plywood_supabase_configured = "true";
        window.print = () => (window.printMode = true);
      });
      await p.addStyleTag({ content: css });
      await p.addScriptTag({ content: js });
      await p.waitForSelector("main");
      await p.waitForTimeout(450);
      console.log(
        current,
        await p.evaluate(() => {
          let m = document.querySelector("main");
          return m
            ? [
                m.scrollWidth - m.clientWidth,
                m.scrollHeight - m.clientHeight,
                ...Array.from(m.querySelectorAll("button"), (e) => e.innerText)
                  .filter(Boolean)
                  .slice(0, 7),
              ]
            : document.body.innerText.slice(0, 80);
        }),
      );

      if (current === "inventory") {
        await p.mouse.move(600, 450);
        await p.mouse.wheel(0, 50000);
        await p.waitForTimeout(300);
        assert.equal(await p.locator("main tbody tr").count(), 120);
        assert.ok(
          await p
            .locator("main tbody tr")
            .last()
            .evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight),
        );
        console.log(
          "STOCK",
          await p
            .locator("main")
            .evaluate((m) => [
              m.scrollTop,
              m.scrollHeight,
              m.querySelectorAll("tbody tr").length,
              m.querySelector("tbody tr:last-child")?.getBoundingClientRect()
                .bottom,
            ]),
        );
      }

      if (process.env.REGISTERS) {
        const report = current === "reports";
        if (report) {
          const downloading = p.waitForEvent("download");
          await p.getByRole("button", { name: /Export Daybook/ }).click();
          const csv = fs.readFileSync(await (await downloading).path(), "utf8");
          assert.ok(csv.includes("Buyer#5") && csv.includes("AUDIT079"));
          console.log("PASS daybook CSV with #");
        }
        await p
          .getByRole("button", {
            name: report ? "Print Daybook" : "Print Sales Register",
          })
          .click();
        if (!report) {
          await p.waitForTimeout(350);
          await p
            .getByRole("button", { name: "Print Register / Save PDF" })
            .click();
        }
        await p.waitForTimeout(180);
        const pdf = await p.pdf({
          preferCSSPageSize: true,
          printBackground: true,
        });
        const pdfjs = await import(
          require("node:url").pathToFileURL(
            require.resolve("pdfjs-dist/legacy/build/pdf.mjs"),
          ).href
        );
        const doc = await pdfjs.getDocument({
          data: new Uint8Array(pdf),
          verbosity: 0,
        }).promise;
        let output = "";
        for (let i = 1; i <= doc.numPages; i++)
          output += (await (await doc.getPage(i)).getTextContent()).items
            .map((t) => t.str)
            .join("");
        assert.equal(new Set(output.match(/AUDIT[0-9]{3}/g)).size, 80);
        assert.doesNotMatch(output, /Quick Income/);
        console.log(
          current,
          doc.numPages,
          output.match(/AUDIT[0-9]+/g)?.length,
          output.slice(0, 80),
          output.slice(-80),
        );
        continue;
      }
      const action = p
        .locator("main")
        .getByRole("button", {
          name: /^(Add Transaction|Add Credit|Add Entity|Add Category|Add Product|Add \/ Adjust Stock|New .*Voucher|Book Salary|New Production|New Journal|Add Employee|\+ Add Bank)/,
        })
        .first();
      if (await action.count())
        try {
          await action.click();
          await p.waitForTimeout(360);
          const dialog = p.locator("[role=dialog]").last();
          if (await dialog.count()) {
            await p.mouse.move(510, 360);
            await p.mouse.wheel(0, 4000);
            await p.waitForTimeout(210);
            assert.ok(
              await dialog.evaluate(
                (d) =>
                  (
                    d.querySelector("button[type=submit]") || d
                  ).getBoundingClientRect().bottom <=
                  innerHeight + 1,
              ),
              current + " submit offscreen",
            );
            console.log(
              "WHEEL",
              current,
              await dialog.evaluate((d) => [
                d.offsetHeight,
                d.scrollTop,
                d.parentElement.scrollTop,
                Math.round(d.getBoundingClientRect().bottom),
                Math.round(
                  d
                    .querySelector("button[type=submit]")
                    ?.getBoundingClientRect().bottom,
                ),
              ]),
            );
            if (process.env.HEIGHT) {
              await p.setViewportSize({ width: 1366, height: 768 });
              await p.waitForTimeout(100);
              await p.mouse.wheel(0, 4000);
              await p.waitForTimeout(130);
              assert.ok(
                await dialog.evaluate(
                  (d) =>
                    (
                      d.querySelector("button[type=submit]") || d
                    ).getBoundingClientRect().bottom <=
                    innerHeight + 1,
                ),
                current + " submit offscreen",
              );
              console.log(
                "768",
                current,
                await dialog.evaluate((d) => [
                  d.scrollTop,
                  d.parentElement.scrollTop,
                  Math.round(
                    d
                      .querySelector("button[type=submit]")
                      ?.getBoundingClientRect().bottom,
                  ),
                ]),
              );
              await p.setViewportSize({
                width: 1024,
                height: Number(process.env.HEIGHT || 600),
              });
            }
            await dialog.locator("button.absolute").last().click();
            await p.waitForTimeout(280);
          }
        } catch (e) {
          process.exitCode = 1;
          console.error(current, e.message.slice(0, 100));
        }
      if (!process.env.HEIGHT && /sales|purchase/.test(current))
        try {
          await p.locator('main button[title^="Print /"]').last().click();
          await p.waitForSelector(".printable-document");
          await p.waitForTimeout(300);
          let buttons = p
            .locator("[role=dialog] button")
            .filter({ hasText: /Print/ });
          console.log(await buttons.allTextContents());
          for (let n = 0; n < (await buttons.count()); n++) {
            await p.evaluate(() => (window.printMode = false));
            await buttons.nth(n).click();
            await p.waitForTimeout(160);
            await p.emulateMedia({ media: "print" });
            console.log(
              await p.evaluate(() => {
                let d = document.querySelector(".printable-document"),
                  w = d.closest("[role=dialog]").parentElement;
                return [
                  window.printMode,
                  d.offsetHeight,
                  getComputedStyle(w).position,
                  w.clientHeight,
                  w.scrollHeight,
                  document.querySelectorAll("[data-radix-portal]").length,
                  d.textContent.includes("TestItem79"),
                  d.innerText.includes("9%"),
                  d.innerText.includes("INDIAN OVERSEAS BANK"),
                ];
              }),
            );
            let pdf = await p.pdf({
              preferCSSPageSize: true,
              printBackground: true,
            });
            console.log(
              "pages",
              pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length,
            );

            const pdfjs = await import(
              require("node:url").pathToFileURL(
                require.resolve("pdfjs-dist/legacy/build/pdf.mjs"),
              ).href
            );
            const doc = await pdfjs.getDocument({
              data: new Uint8Array(pdf),
              verbosity: 0,
            }).promise;
            let output = "";
            for (let i = 1; i <= doc.numPages; i++)
              output += (await (await doc.getPage(i)).getTextContent()).items
                .map((t) => t.str)
                .join("");
            assert.ok(await p.evaluate(() => window.printMode));
            assert.equal(
              new Set(output.match(/TestItem\d+/gi)).size,
              Number(process.env.LINES || 80),
            );
            assert.doesNotMatch(
              output,
              /Quick Income|INDIAN OVERSEAS BANK|9%|DELUXE PLY/,
            );
            console.log(
              "Extracted",
              output.match(/TestItem\d+/gi)?.length,
              output.slice(0, 65),
              output.slice(-100),
            );

            await p.emulateMedia({ media: "screen" });
            await p.waitForTimeout(100);
          }
          await p.locator("[role=dialog] button.absolute").last().click();
          await p.waitForTimeout(280);
          fail = true;
          await p.locator('main button[title^="Print /"]').last().click();
          await p.waitForTimeout(900);
          await p.waitForSelector("[role=dialog]", { state: "hidden" });
          console.log(
            "failed load",
            await p
              .locator("[role=dialog]")
              .allInnerTexts()
              .then((a) => a.join().slice(0, 120)),
          );
          fail = false;
        } catch (e) {
          process.exitCode = 1;
          console.error(current, e.message.slice(0, 220));
          fail = false;
        }
    }
  } finally {
    await b.close();
  }
})();
