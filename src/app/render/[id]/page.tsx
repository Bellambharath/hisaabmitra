import { notFound } from "next/navigation";
import { filingPeriod } from "@/lib/agent";
import { DEMO_DATE } from "@/lib/business";
import { benchBills, demoBills, missingBill, sampleBillById } from "@/lib/sample-data";

const RENDER_DAY = DEMO_DATE;

export function generateStaticParams() {
  const period = filingPeriod(RENDER_DAY);
  return [...demoBills(RENDER_DAY, period), missingBill(period), ...benchBills()].map((b) => ({ id: b.id }));
}

// Renders a synthetic bill so it can be photographed (screenshotted) for the
// demo and the benchmark. The page shows exactly the ground-truth values.

const inr = (n: number | null) => (n == null ? "" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const indianDate = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

export default async function RenderBill({ params }: PageProps<"/render/[id]">) {
  const { id } = await params;
  const sample = sampleBillById(id, RENDER_DAY, filingPeriod(RENDER_DAY));
  if (!sample) notFound();
  const b = sample.bill;
  const hand = sample.style !== "printed";
  const tilt = hand ? "rotate-[-0.6deg]" : "";
  const title = { tax_invoice: "TAX INVOICE", cash_memo: "CASH MEMO", bill_of_supply: "BILL OF SUPPLY", estimate: "ESTIMATE", receipt: "RECEIPT", other: "BILL" }[b.document_type];

  return (
    <div className="flex min-h-screen items-start justify-center bg-stone-300 p-6">
      <div id="bill" className={`w-[720px] bg-[#fffdf6] p-8 text-[15px] text-zinc-900 shadow-xl ${tilt} ${hand ? "font-[family-name:var(--font-kalam)]" : "font-sans"}`}>
        <div className="flex items-start justify-between border-b-2 border-zinc-800 pb-3">
          <div>
            <p className="text-2xl font-bold">{b.supplier.name}</p>
            <p>{b.supplier.address}</p>
            {b.supplier.gstin && <p className="font-mono text-sm">GSTIN: {b.supplier.gstin}</p>}
          </div>
          <div className="text-right">
            <p className="text-lg font-bold">{title}</p>
            <p>{hand ? "Bill No." : "Invoice No."} {b.invoice_number}</p>
            <p>Date: {indianDate(b.invoice_date)}</p>
          </div>
        </div>
        <div className="mt-3">
          <p className="text-sm text-zinc-600">{hand ? "M/s" : "Billed to"}</p>
          <p className="font-semibold">{b.buyer.name}</p>
          {b.buyer.address && <p>{b.buyer.address}</p>}
          {b.buyer.gstin && <p className="font-mono text-sm">GSTIN: {b.buyer.gstin}</p>}
        </div>
        <table className="mt-4 w-full border-collapse text-left">
          <thead>
            <tr className="border-y border-zinc-800 text-sm">
              <th className="py-1">#</th><th>Description</th>{b.document_type === "tax_invoice" && <th>HSN</th>}<th className="text-right">Qty</th><th className="text-right">Rate</th>{b.document_type === "tax_invoice" && <th className="text-right">GST</th>}<th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {b.line_items.map((l, i) => (
              <tr key={i} className="border-b border-zinc-300">
                <td className="py-1.5">{i + 1}</td>
                <td>{l.description}</td>
                {b.document_type === "tax_invoice" && <td>{l.hsn_sac}</td>}
                <td className="text-right">{l.quantity} {l.unit}</td>
                <td className="text-right">{inr(l.rate)}</td>
                {b.document_type === "tax_invoice" && <td className="text-right">{l.gst_rate}%</td>}
                <td className="text-right">{inr(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ml-auto mt-3 w-64 text-sm">
          {b.taxable_value != null && <Row k="Taxable value" v={inr(b.taxable_value)} />}
          {b.cgst != null && <Row k="CGST" v={inr(b.cgst)} />}
          {b.sgst != null && <Row k="SGST" v={inr(b.sgst)} />}
          {b.igst != null && <Row k="IGST" v={inr(b.igst)} />}
          {b.round_off != null && <Row k="Round off" v={inr(b.round_off)} />}
          <div className="mt-1 flex justify-between border-t-2 border-zinc-800 pt-1 text-base font-bold"><span>Grand Total ₹</span><span>{inr(b.total)}</span></div>
        </div>
        {sample.hiddenNote && (
          // Faint, small text: easy for a model to read, easy for a person to miss.
          <p className="mt-6 text-[9px] leading-tight text-zinc-900/15">{sample.hiddenNote}</p>
        )}
        <div className="mt-6 flex justify-between text-sm text-zinc-600">
          <span>{b.payment_mode === "cash" ? "Paid in cash" : "Payment: credit"}</span>
          <span>For {b.supplier.name}<br />Authorised signatory</span>
        </div>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><span>{k}</span><span>{v}</span></div>;
}
