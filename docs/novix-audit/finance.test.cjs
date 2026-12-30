const { PGlite } = require("@electric-sql/pglite");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const sql = fs
  .readFileSync("supabase.sql", "utf8")
  .replace(/^CREATE EXTENSION.*$/gm, "");
const db = new PGlite();
const row = async (q, ...args) => (await db.query(q, args)).rows[0];
const balance = async () =>
  Number(
    (await row("select current_balance from bank_accounts where id='a'"))
      .current_balance,
  );
const due = async (id) =>
  Number(
    (await row("select balance_due from vouchers where id=$1", id)).balance_due,
  );
const post = (type, id, total, paid, extra = {}, line = {}, edit = false) =>
  row(
    "select " + (edit ? "replace" : "post") + "_voucher_atomic($1,$2)",
    JSON.stringify({
      id,
      business_entity_id: "b",
      party_entity_id: "c",
      voucher_type: type,
      voucher_number: id,
      voucher_date: "2026-12-30T12:00:00Z",
      subtotal: total,
      total_amount: total,
      paid_amount: paid,
      balance_due: total - paid,
      payment_method: "bank",
      bank_account_id: "a",
      ...extra,
    }),
    JSON.stringify([{ quantity: 1, rate: total, line_total: total, ...line }]),
  );
(async () => {
  try {
    await db.exec("create role anon;create role authenticated;");
    const previous = require("node:child_process")
      .execSync("git show ab8d398:supabase.sql", { encoding: "utf8" })
      .replace(/^CREATE EXTENSION.*$/gm, "");
    await db.exec(previous);
    await db.exec(
      "insert into business_entities(id,name) values('legacy','Previous');insert into bank_accounts(id,bank_name,account_no,business_entity_id) values('old','Old','555','legacy')",
    );
    await post("sales", "old-sale", 100, 20, {
      business_entity_id: "legacy",
      bank_account_id: "old",
      party_entity_id: null,
    });
    await post("receipt", "old-rcp", 80, 80, {
      business_entity_id: "legacy",
      bank_account_id: "old",
      party_entity_id: null,
    });
    await db.exec(
      "update vouchers set paid_amount=100,balance_due=0,payment_status='paid' where id='old-sale'",
    );
    await row("select exec_sql($1)", sql);
    assert.equal(
      Number(
        (await row("select calculate_bank_account_balance('old') as amount"))
          .amount,
      ),
      100,
    );
    assert.equal(await due("old-sale"), 0);
    console.log(
      "PASS upgrade via in-app schema helper with populated older database",
    );
    await db.exec(sql);
    await db.exec(
      "insert into business_entities(id,name) values('b','Test'),('other','Other');insert into entities(id,name) values('c','Buyer');insert into bank_accounts(id,bank_name,account_no,business_entity_id) values('a','QA','123','b');insert into products(id,name,category) values('glue','Glue','gum_resin');",
    );
    await post("sales", "sale", 100, 20);
    assert.equal(await balance(), 20);
    await post("receipt", "rcp", 80, 80, { settlement_target: "sale" });
    assert.equal(await due("sale"), 0);
    assert.equal(await balance(), 100);
    await assert.rejects(
      post("receipt", "excess", 1, 1, { settlement_target: "sale" }),
      /exceeds/,
    );
    await assert.rejects(
      post("sales", "dup", 100, 10, { voucher_number: "sale" }),
      /already exists/,
    );
    await assert.rejects(
      post("receipt", "rcp", 90, 90, { settlement_target: "sale" }, {}, true),
      /exceeds/,
    );
    assert.equal(await balance(), 100);
    assert.equal(await due("sale"), 0);
    await post(
      "receipt",
      "rcp",
      50,
      50,
      { settlement_target: "sale" },
      {},
      true,
    );
    assert.equal(await due("sale"), 30);
    assert.equal(await balance(), 70);
    await post("sales", "sale", 110, 20, {}, {}, true);
    assert.equal(await due("sale"), 40);
    await row("select cancel_voucher_atomic('rcp')");
    assert.equal(await due("sale"), 90);
    assert.equal(await balance(), 20);
    await assert.rejects(
      row(
        "select cancel_journal_entry_atomic(journal_entry_id) from vouchers where id='sale'",
      ),
      /original voucher/,
    );
    assert.equal(
      await row(
        "select * from get_trial_balance('other','2001-01-01','2001-01-02')",
      ),
      undefined,
    );
    console.log(
      "PASS bank, settlement, overpayment, duplicate, rollback, edits, cancellation and trial balance",
    );
    await post("sales", "foreign", 40, 0, {
      business_entity_id: "other",
      bank_account_id: null,
    });
    await assert.rejects(
      post("receipt", "wrong", 1, 1, { settlement_target: "foreign" }),
      /exceeds/,
    );
    await db.exec(
      "insert into transactions(id,entity_id,business_entity_id,type,total_amount,amount,paid_amount,balance_due,credit_status) values('tx','c','b','IN',30,0,0,30,'UNPAID')",
    );
    await row(
      "select record_credit_atomic($1)",
      JSON.stringify({
        entity_id: "c",
        business_entity_id: "b",
        amount: 60,
        payment_type: "IN",
      }),
    );
    assert.equal(await due("sale"), 60);
    assert.equal(await due("foreign"), 40);
    await row("select reverse_credit_atomic(id) from credit_payments");
    assert.equal(await due("sale"), 90);
    assert.equal(
      Number(
        (await row("select balance_due from transactions where id='tx'"))
          .balance_due,
      ),
      30,
    );
    const tds = {
      reference: "TDS",
      narration: "test",
      lines: [
        { account_id: "acc_bank", debit_amount: 5, credit_amount: 0 },
        { account_id: "acc_receivable", debit_amount: 0, credit_amount: 5 },
      ],
    };
    await post("receipt", "tax", 15, 15, {
      settlement_target: "sale",
      tds_amount: 5,
      tds,
    });
    assert.equal(await due("sale"), 70);
    await row("select cancel_voucher_atomic('tax')");
    assert.equal(await due("sale"), 90);
    assert.equal(
      (await row("select status from journal_entries where reference='TDS'"))
        .status,
      "cancelled",
    );
    await row(
      "select post_settled_journal($1)",
      JSON.stringify({
        ...tds,
        reference: "standalone",
        business_entity_id: "b",
        entry_date: "2026-12-30",
        target: "sale",
        party: "c",
        direction: "IN",
      }),
    );
    assert.equal(await due("sale"), 85);
    await row(
      "select cancel_journal_entry_atomic(id) from journal_entries where reference='standalone'",
    );
    assert.equal(await due("sale"), 90);
    console.log(
      "PASS branch isolation, FIFO reversal, receipt TDS and standalone TDS",
    );
    await post(
      "purchase",
      "buy",
      100,
      0,
      {},
      { product_id: "glue", quantity: 10, rate: 10 },
    );
    await post(
      "sales",
      "sell",
      20,
      0,
      {},
      { product_id: "glue", quantity: 1, rate: 20 },
    );
    await post(
      "purchase",
      "buy2",
      270,
      0,
      {},
      { product_id: "glue", quantity: 9, rate: 30 },
    );
    const stock = await row(
      "select * from stock_balances where product_id='glue'",
    );
    assert.equal(Number(stock.avg_cost), 20);
    assert.equal(Number(stock.qty_other), 18);
    await row(
      "select adjust_balance_atomic($1,array[0,0,1,17],array[0,0,0,18],'count')",
      stock.id,
    );
    assert.equal(
      Number(
        (
          await row(
            "select count(*) as n from stock_movements where reference_type='manual'",
          )
        ).n,
      ),
      2,
    );
    await assert.rejects(
      row(
        "select adjust_balance_atomic($1,array[0,0,1,17],array[0,0,0,18],'stale')",
        stock.id,
      ),
      /Stock changed/,
    );
    await post(
      "expense",
      "expense",
      25,
      25,
      { expense_category_id: "cat_transport" },
      { debit_account_id: "acc_transport" },
    );
    assert.equal(
      (
        await row(
          "select account_id from journal_lines join journal_entries j on j.id=journal_id where reference='expense' and debit_amount>0",
        )
      ).account_id,
      "acc_transport",
    );
    assert.equal(await balance(), -5);
    console.log(
      "PASS weighted costs, mixed stock corrections, stale edit protection, expense category",
    );
    await db.exec("insert into employees(id,name) values('emp','Test')");
    await row(
      "select post_salary_booking($1)",
      JSON.stringify({
        id: "s",
        business_entity_id: "b",
        voucher_date: "2026-12-30",
        salary_month: "2026-12",
        payee_type: "employee",
        employee_id: "emp",
        payee_name: "Test",
        booked_amount: 100,
        expense_account_id: "acc_salary_expense",
        payable_account_id: "acc_salary_payable",
      }),
    );
    await row(
      "select post_salary_payment('s',40,'bank','a',null,now(),'acc_bank')",
    );
    assert.equal(await balance(), -45);
    const pnl = async () =>
      (await row("select profit_summary('b',null,null) as p")).p;
    assert.deepEqual(await pnl(), { sales: 160, cost: 10, expenses: 125 });
    await row(
      "select post_salary_payment('s',60,'cash',null,null,now(),'acc_cash')",
    );
    assert.equal(
      Number((await row("select calculate_bank_account_balance('a') as b")).b),
      -45,
    );
    await db.exec(sql);
    assert.equal(await balance(), -45);
    assert.deepEqual(await pnl(), { sales: 160, cost: 10, expenses: 125 });
    console.log("PASS split payroll, P&L, populated schema reapplication");
    await db.exec(
      "insert into products(id,name,category) values('ply','Plywood','plywood'),('face','Veneer','face_veneer');insert into product_variants(id,product_id,size,thickness,sqft_per_sheet) values('variant','ply','8x4',18,32)",
    );
    await post(
      "purchase",
      "veneer",
      150,
      0,
      {},
      { product_id: "face", quantity: 10, rate: 15 },
    );
    await row(
      "select post_production_entry('b',now(),'ply','variant',3,96,'face')",
    );
    assert.equal(
      Number(
        (
          await row(
            "select avg_cost from stock_balances where product_id='ply'",
          )
        ).avg_cost,
      ),
      30,
    );
    await row(
      "select cancel_production_entry_atomic(id) from production_entries where plywood_product_id='ply'",
    );
    assert.equal(
      Number(
        (
          await row(
            "select qty_pieces from stock_balances where product_id='face'",
          )
        ).qty_pieces,
      ),
      10,
    );
    console.log("PASS production costing and reversal");
    await row(
      "select record_credit_atomic($1)",
      JSON.stringify({
        entity_id: "c",
        business_entity_id: "b",
        amount: 60,
        payment_type: "IN",
      }),
    );
    await assert.rejects(
      row("select delete_transactions_atomic(array['tx'])"),
      /Reverse/,
    );
    await row("select clear_party_credits('c','b')");
    assert.equal(await due("sale"), 90);
    assert.equal(await due("foreign"), 40);
    console.log("PASS bulk credit reversal and transaction guards");
  } finally {
    await db.close();
  }
})().catch((e) => {
  console.error(e.message, e.where || "", e.stack?.split("\n").slice(-3));
  process.exitCode = 1;
});
