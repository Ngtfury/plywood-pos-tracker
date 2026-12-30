const { PGlite } = require("@electric-sql/pglite"),
  fs = require("fs");
(async () => {
  let db = new PGlite(),
    sql = fs
      .readFileSync("supabase.sql", "utf8")
      .replace(/^CREATE EXTENSION.*$/gm, "");
  const q = async (s, p = []) => console.log((await db.query(s, p)).rows);
  try {
    await db.exec("create role anon; create role authenticated;");
    await db.exec(sql);
    console.log("schema OK");
    await db.exec(sql);
    console.log("repeat OK");
    await db.exec(
      "insert into business_entities(id,name) values ('b','Test'); insert into bank_accounts(id,bank_name,account_no,business_entity_id) values ('a','QA','000','b');insert into products(id,name,category) values ('p','Glue','gum_resin')",
    );
    async function post(type, id, amount, paid, extras = {}, line = {}) {
      try {
        await q("select post_voucher_atomic($1,$2)", [
          JSON.stringify({
            id,
            business_entity_id: "b",
            voucher_type: type,
            voucher_number: id,
            voucher_date: "2026-12-30T12:00:00Z",
            subtotal: amount,
            total_amount: amount,
            paid_amount: paid,
            balance_due: amount - paid,
            payment_method: "bank",
            bank_account_id: "a",
            ...extras,
          }),
          JSON.stringify([
            { quantity: 1, rate: amount, line_total: amount, ...line },
          ]),
        ]);
      } catch (e) {
        console.log(type, e.message, e.where?.slice(0, 100));
      }
    }
    await post("sales", "sale", 100, 20);
    await post("receipt", "receipt", 80, 80);
    await db.exec(
      "update vouchers set paid_amount=100,balance_due=0,payment_status='paid' where id='sale'",
    );
    await q(
      "select calculate_bank_account_balance('a'),current_balance from bank_accounts where id='a'",
    );
    await q("select cancel_voucher_atomic('receipt')");
    await q(
      "select paid_amount,balance_due,calculate_bank_account_balance('a') from vouchers where id='sale'",
    );
    await post(
      "expense",
      "expense",
      25,
      25,
      { bank_account_id: null },
      { debit_account_id: "acc_transport" },
    );
    await q(
      "select account_id,debit_amount from journal_lines join journal_entries on journal_id=journal_entries.id where reference='expense'",
    );
    await post(
      "purchase",
      "buy",
      100,
      0,
      {},
      { product_id: "p", quantity: 10, rate: 10 },
    );
    await post(
      "sales",
      "sell",
      20,
      0,
      {},
      { product_id: "p", quantity: 1, rate: 20 },
    );
    await q(
      "select qty_other,avg_cost from stock_balances where product_id='p'",
    );
    await q(
      "select count(*) as on_day from vouchers where voucher_date <= '2026-12-30' and voucher_date >= '2026-12-30'",
    );

    try {
      await db.exec(
        "insert into stock_movements(business_entity_id,product_id,movement_type,qty_other,reference_type) values ('b','p','adjustment_in',1,'manual_balance_edit')",
      );
    } catch (e) {
      console.log(e.message);
    }
    await post("sales", "dup", 10, 0, { voucher_number: "sale" });
    await post("sales", "rounded", 100, 0, { subtotal: 100.4 });

    await post(
      "purchase",
      "buy2",
      270,
      0,
      {},
      { product_id: "p", quantity: 9, rate: 30 },
    );
    await q(
      "select qty_other,avg_cost from stock_balances where product_id='p'",
    );
    await q(
      "select account_id,total_debit,total_credit from get_trial_balance('other','2001-01-01','2001-01-02') where total_credit>0",
    );
    await q(
      "select cancel_journal_entry_atomic(journal_entry_id) from vouchers where id='sale'",
    );
    await q(
      "select v.status,j.status as journal from vouchers v join journal_entries j on j.id=v.journal_entry_id where v.id='sale'",
    );
    await db.exec("insert into employees(id,name) values ('emp','Test')");
    await q("select post_salary_booking($1)", [
      JSON.stringify({
        id: "s",
        business_entity_id: "b",
        voucher_date: "2026-12-30",
        salary_month: "2026-12",
        payee_type: "employee",
        payee_name: "Test",
        employee_id: "emp",
        booked_amount: 100,
        expense_account_id: "acc_salary_expense",
        payable_account_id: "acc_salary_payable",
      }),
    ]);
    await q(
      "select post_salary_payment('s',40,'bank','a',null,now(),'acc_bank')",
    );
    await q("select calculate_bank_account_balance('a')");
    await q(
      "select post_salary_payment('s',60,'cash',null,null,now(),'acc_cash')",
    );
    await q(
      "select paid_amount,payment_method,bank_account_id,calculate_bank_account_balance('a') from salary_records",
    );
  } catch (e) {
    console.error(
      e.message,
      e.where,
      e.position,
      sql.slice(+e.position - 60, +e.position + 100),
    );
    process.exitCode = 1;
  } finally {
    await db.close();
  }
})();
