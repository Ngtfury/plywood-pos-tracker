import { Fragment } from "react";
import {
  getStateFromGstin,
  numberToIndianWords,
  parseVoucherReference,
  sqftToSqm,
  type Voucher,
  type VoucherTaxSplit,
} from "@/lib/db/erp";

const money = (n: number) =>
  Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const area = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " SQM";
function date(value?: string) {
  const parts = value?.match(/^(\d{4})-(\d\d)-(\d\d)/);
  return parts
    ? Number(parts[3]) +
        "-" +
        ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][
          Number(parts[2]) - 1
        ] +
        "-" +
        parts[1].slice(-2)
    : value;
}
function Fields({ rows }: { rows: [string, string | undefined][] }) {
  return (
    <dl>
      {rows.map(([key, value]) => (
        <Fragment key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
function words(amount: number, label: string) {
  return (
    <div className="words">
      <span style={{ float: "right" }}>E. &amp; O.E.</span>
      {label} (in words)
      <br />
      <strong>{numberToIndianWords(amount)}</strong>
    </div>
  );
}
export function SalesInvoice({
  voucher: v,
  split: s,
  copy,
  roundOff,
}: {
  voucher: Voucher;
  split: VoucherTaxSplit;
  copy: string;
  roundOff: number;
}) {
  const meta = parseVoucherReference(v.reference),
    e = meta.eInvoice ?? {},
    t = v.transport ?? {},
    ship = v.shipping;
  const pan = e.companyPan || v.business_entity_gstin?.slice(2, 12);
  const seller = v.business_entity_name;
  const interstate = s.isInterState;
  function party(shipping: boolean) {
    const other = shipping && ship?.sameAsBuyer === false ? ship : undefined;
    const address = other ? other.address : v.party_entity_address;
    const gstin = other ? other.gstin : v.party_entity_gstin;
    const state = getStateFromGstin((other ? other.stateCode : e.billStateCode) || gstin);
    const code = state?.code || s.placeOfSupplyCode;
    const pin = (shipping && e.shipPin) || (!other && e.billPin) || address?.match(/\b\d{6}\b/)?.[0];
    const phone =
      (shipping && e.shipMobile) || (!other ? e.billMobile || v.party_entity_phone : undefined);
    return (
      <section>
        {shipping ? "Shipped To" : "Billed To"}
        <br />
        <strong>{other ? other.consigneeName : v.party_entity_name || meta.targetEntityName}</strong>
        <div style={{ whiteSpace: "pre-line" }}>{address}</div>
        <Fields
          rows={[
            ["Party Mobile No", phone],
            [
              "State",
              (other?.state || state?.name || s.placeOfSupplyName) +
                (code && code !== "—" ? " (" + code + ")" : ""),
            ],
            ["Party Pincode", pin || undefined],
            ["Party GSTIN", gstin],
          ]}
        />
      </section>
    );
  }
  const groups = new Map<string, { hsn: string; rate: number; base: number; tax: number }>();
  const quantities = new Map<string, number>();
  let sqm = 0;
  const lines = (v.lines || []).map((l) => {
    const item = e.items?.[l.line_no - 1];
    const hsn = item?.hsn || e.hsnCode || "44129990",
      rate = Number(l.tax_percent ?? s.taxPercent);
    const tax = Number(l.tax_amount || 0),
      base = Math.round((Number(l.line_total) - tax) * 100) / 100;
    const key = hsn + "/" + rate;
    const g = groups.get(key) ?? { hsn, rate, base: 0, tax: 0 };
    g.base += base;
    g.tax += tax;
    groups.set(key, g);
    const unit = (l.unit || "").toUpperCase();
    const qty = Number(l.quantity);
    if (unit) quantities.set(unit, (quantities.get(unit) || 0) + qty);
    const alt = Number(item?.altSqm || sqftToSqm(l.quantity_sqft || 0));
    sqm += Math.round(alt * 1000) / 1000;
    const spec =
      item?.spec ||
      [l.variant_size, l.variant_thickness ? l.variant_thickness + " mm" : ""]
        .filter(Boolean)
        .join(" / ");
    return (
      <tr key={l.line_no}>
        <td>{l.line_no}</td>
        <td>
          <strong>{l.description || l.product_name}</strong>
          {spec && (
            <div>
              <i>{spec}</i>
            </div>
          )}
        </td>
        <td>{hsn}</td>
        <td>{rate}%</td>
        <td>
          <b>{alt ? area(alt) : ""}</b>
        </td>
        <td>
          <b>{unit ? qty.toLocaleString("en-IN") + " " + unit : ""}</b>
        </td>
        <td>{money(l.rate)}</td>
        <td>{unit}</td>
        <td>
          <b>{money(base)}</b>
        </td>
      </tr>
    );
  });
  const taxes: [string, number][] = interstate
    ? [["IGST", s.igstAmount]]
    : [
        ["CGST", s.cgstAmount],
        ["SGST", s.sgstAmount],
      ];
  if (roundOff) taxes.push(["Round Off", roundOff]);
  let taxThrough = 0,
    allocated = 0;
  const summary = Array.from(groups, ([key, g]) => {
    taxThrough += g.tax;
    const cumulative = v.tax_amount ? Math.round(((taxThrough * s.cgstAmount) / v.tax_amount) * 100) : 0;
    const cgst = (cumulative - allocated) / 100;
    allocated = cumulative;
    const centralRate = g.rate === s.taxPercent ? s.cgstPercent : g.rate / 2;
    return (
      <tr key={key}>
        <td>{g.hsn}</td>
        <td>{money(g.base)}</td>
        {interstate ? (
          <>
            <td>{g.rate}%</td>
            <td>{money(g.tax)}</td>
          </>
        ) : (
          <>
            <td>{centralRate}%</td>
            <td>{money(cgst)}</td>
            <td>{Number((g.rate - centralRate).toFixed(4))}%</td>
            <td>{money(g.tax - cgst)}</td>
          </>
        )}
        <td>{money(g.tax)}</td>
      </tr>
    );
  });
  return (
    <article id="printable-tax-invoice" className="printable-document sales-paper">
      <header>
        <div className="pair identity">
          <Fields
            rows={[
              ["IRN", e.irn],
              ["Ack No.", e.ackNo],
              ["Ack Date", date(e.ackDate)],
            ]}
          />
          <div>e-Invoice{e.qrImage && <img src={e.qrImage} alt="e-Invoice QR" />}</div>
        </div>
        <div className="pair">
          <span>GSTIN : &nbsp;{v.business_entity_gstin}</span>
          <span>({copy})</span>
        </div>
        <div style={{ textAlign: "center" }}>
          <h1>{seller}</h1>
          {v.business_entity_address}
          <br />
          CIN : {e.cin} &nbsp; , &nbsp; PAN : {pan}
        </div>
        <div className="halves">
          <Fields
            rows={[
              ["Invoice No.", v.voucher_number],
              ["Dated", date(v.voucher_date)],
              ["Place of Supply", s.placeOfSupplyName],
              ["Reverse Charge", e.reverseCharge || "N"],
              ["Destination", t.destination],
            ]}
          />
          <Fields
            rows={[
              ["E Waybill No", t.ewayBillNo],
              ["Vehicle No", t.vehicleNumber],
              ["PO Number", t.buyerOrderNo],
              ["PO Date", date(t.buyerOrderDate)],
              ["Terms of Delivery", e.termsOfDelivery],
            ]}
          />
        </div>
        {(t.lrNumber || meta.customRef || (t.dispatchedThrough && t.dispatchedThrough !== "Road")) && (
          <div>
            {[
              t.lrNumber && "LR No. " + t.lrNumber,
              meta.customRef && "Ref. " + meta.customRef,
              t.dispatchedThrough,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        )}
        <div className="halves parties">
          {party(false)}
          {party(true)}
        </div>
      </header>

      <table className="goods">
        <colgroup>
          {[4, 27, 10, 6, 12, 11, 10, 6, 14].map((w, i) => (
            <col key={i} style={{ width: w + "%" }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {[
              "Sl No.",
              "Description of Goods",
              "HSN/SAC",
              "GST Rate",
              "Alt. Quantity",
              "Quantity",
              "Rate",
              "per",
              "Amount",
            ].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{lines}</tbody>
        <tbody style={{ breakInside: "avoid" }}>
          <tr>
            <td />
            <td />
            <td />
            <td />
            <td />
            <td />
            <td />
            <td />
            <td style={{ borderTop: "1px solid" }}>{money(v.subtotal)}</td>
          </tr>
          {taxes.map(([key, value]) => (
            <tr key={key}>
              <td />
              <td style={{ textAlign: "right" }}>
                <b>
                  <i>{key}</i>
                </b>
              </td>
              <td />
              <td />
              <td />
              <td />
              <td />
              <td />
              <td>
                <b>{money(value)}</b>
              </td>
            </tr>
          ))}
          <tr style={{ height: lines.length <= 2 ? "18mm" : "3mm" }}>
            {Array.from({ length: 9 }, (_, i) => (
              <td key={i} />
            ))}
          </tr>
          <tr className="total">
            <td />
            <td style={{ textAlign: "right" }}>Total</td>
            <td />
            <td />
            <td>{sqm ? area(sqm) : ""}</td>
            <td>
              {Array.from(quantities, ([u, q]) => (
                <div key={u}>
                  {q.toLocaleString("en-IN")} {u}
                </div>
              ))}
            </td>
            <td />
            <td />
            <td>₹ {money(v.total_amount)}</td>
          </tr>
        </tbody>
      </table>
      {words(v.total_amount, "Amount Chargeable")}
      <table className="taxes">
        <colgroup>
          {(interstate ? [52, 13, 8, 13, 14] : [28, 14, 8, 14, 8, 14, 14]).map((width, i) => (
            <col key={i} style={{ width: width + "%" }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th rowSpan={2}>
              HSN/SAC
            </th>
            <th rowSpan={2}>Taxable Value</th>
            <th colSpan={2}>{interstate ? "Integrated" : "Central"} Tax</th>
            {!interstate && <th colSpan={2}>State Tax</th>}
            <th rowSpan={2}>Total Tax Amount</th>
          </tr>
          <tr>
            <th>Rate</th>
            <th>Amount</th>
            {!interstate && (
              <>
                <th>Rate</th>
                <th>Amount</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {summary}
          <tr className="total">
            <td>Total</td>
            <td>{money(v.subtotal)}</td>
            <td />
            <td>{money(interstate ? s.igstAmount : s.cgstAmount)}</td>
            {!interstate && (
              <>
                <td />
                <td>{money(s.sgstAmount)}</td>
              </>
            )}
            <td>{money(v.tax_amount)}</td>
          </tr>
        </tbody>
      </table>
      <footer>
        {words(v.tax_amount, "Tax Amount Chargeable")}
        <div className="halves closing">
          <div>
            <div style={{ marginBottom: "2mm" }}>
              Company's PAN &emsp; : &nbsp; <b>{pan}</b>
            </div>
            <u>Declaration</u>
            <br />
            We declare that this invoice shows the actual price of the goods described and that all
            particulars are true and correct.
          </div>
          <div>
            Company's Bank Details
            <Fields
              rows={[
                ["A/c Holder's Name", e.holder || seller],
                ["Bank Name", v.bank_name],
                ["A/c No.", v.account_no],
                ["Branch & IFS Code", [v.bank_branch, v.bank_ifsc].filter(Boolean).join(" & ")],
                ["SWIFT Code", e.swift],
              ]}
            />
            <div className="signature">
              <b>for {seller}</b>
              <span>Authorised Signatory</span>
            </div>
          </div>
        </div>
        <div style={{ textAlign: "center", paddingTop: "4mm" }}>
          <u>This is a Computer Generated Invoice</u>
        </div>
      </footer>
    </article>
  );
}
