import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { FilePlus, FileText, History, Pause, Pencil, Repeat, Trash2, Undo2, X } from 'lucide-react';
import BillTable from '../components/BillTable.jsx';
import CreditNotePrint from '../components/CreditNotePrint.jsx';
import Dialog from '../components/Dialog.jsx';
import DoneDialog from '../components/DoneDialog.jsx';
import HeldDialog from '../components/HeldDialog.jsx';
import NewProductDialog from '../components/NewProductDialog.jsx';
import Kbd from '../components/Kbd.jsx';
import OrderPanel from '../components/OrderPanel.jsx';
import PageHeader from '../components/PageHeader.jsx';
import PaymentDialog from '../components/PaymentDialog.jsx';
import QuotePickerDialog from '../components/QuotePickerDialog.jsx';
import Receipt from '../components/Receipt.jsx';
import ReturnDialog from '../components/ReturnDialog.jsx';
import ScanBar from '../components/ScanBar.jsx';
import { locationById } from '../config.js';
import { useSession } from '../context/SessionContext.jsx';
import { useStore } from '../context/StoreContext.jsx';
import { billKey, useBill } from '../hooks/useBill.js';
import { useClock } from '../hooks/useClock.js';
import { useCustomerLookup } from '../hooks/useCustomerLookup.js';
import { useLocalStorage } from '../hooks/useLocalStorage.js';
import { useScanner } from '../hooks/useScanner.js';
import { billNumber, buildBill, capDiscount, countLabel, nextSeq } from '../lib/bill.js';
import { findProduct, SEASON, seasonCount } from '../lib/catalogue.js';
import { isValidMobile, isValidName, phoneDigits } from '../lib/customer.js';
import { inr } from '../lib/money.js';
import { offlineKey, peekOfflineNo } from '../lib/offline.js';
import { printReceipt } from '../lib/print.js';
import { setPaper } from '../lib/paper.js';
import { newId } from '../lib/uid.js';

const toolButton =
  'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-ink-2 transition-colors enabled:hover:bg-mist enabled:hover:text-ink disabled:opacity-40';
const madeAt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** A bill's lines as the server takes them: code, qty and any discount on the line alone. */
const linesOut = (lines) => lines.map((l) => ({ code: l.code, qty: l.qty, ...(l.discount && l.off > 0 ? { discount: l.discount } : {}) }));

/**
 * One showroom's billing counter. The bill in progress and held bills are kept in this browser per showroom;
 * a completed bill goes to the server, which gives it its number and takes it off stock. The number shown while
 * billing is the next one the server will most likely give.
 *
 * Returns and exchanges start here too (Return / exchange): a refund is paid out in cash straight away; an
 * exchange puts the returned value on this bill as a credit, and is saved with it when the bill is paid.
 *
 * A saved bill can be edited here too (Sales → Edit bill, behind its own password): it opens on the counter with its
 * items, discounts and customer, and Collect saves the changes over it, with a fresh payment for the new total. It
 * keeps its number and date.
 *
 * Manual discounts (the whole bill's and each line's own) ask for the discount password once a bill: after that the
 * bill stays unlocked until it is done, cleared, held or swapped for another. Editing a bill unlocks them with it.
 */
const Counter = ({ location, intent, onMenu, onNavigate }) => {
  const shop = locationById(location);
  const now = useClock();
  const session = useSession();
  const bill = useBill(location);
  const { recordSale, recordReturn, editSale, findBill, stockOf, sales, quotes, settings, offline } = useStore();
  const editing = bill.editing; // the saved bill being edited, if any (useBill)
  const [unlocked, setUnlocked] = useState(false); // the discount password was given for this bill's discounts
  if (unlocked && !bill.items.length) setUnlocked(false); // a new bill asks again
  const discountsOpen = unlocked || Boolean(editing);
  const [held, setHeld] = useLocalStorage(`billing-held-${session?.demo ? 'demo-' : ''}${location}`, []);
  const [exchange, setExchange] = useState(null); // items coming back: { saleId, lines, reason, value, bill }
  const [refunded, setRefunded] = useState(null); // the credit note of a cash refund, for its dialog
  const [printDoc, setPrintDoc] = useState(null); // what prints: { sale } or { note }
  const [busy, setBusy] = useState(false);
  const [newProduct, setNewProduct] = useState(null); // what was scanned or typed but isn't in the list
  // ids for the bill being paid, so a retry after a dropped connection saves it once; new for every new bill
  const ids = useRef({ sale: newId(), ret: newId() });

  // The customer: whichever of mobile and name the admin requires is checked on F12 / Collect; either can
  // be made optional in Settings. A bill sent over from a quotation (Bill this) comes with its customer.
  const [phone, setPhone] = useState(() => bill.customer?.phone ?? '');
  const [name, setName] = useState(() => bill.customer?.name ?? '');
  const [phoneError, setPhoneError] = useState('');
  const [nameError, setNameError] = useState('');
  const [method, setMethod] = useState('cash');
  const [dialog, setDialog] = useState(null); // 'pay' | 'done' | 'held'
  const [notice, setNotice] = useState(null);
  const [lastSale, setLastSale] = useState(null);
  const [printJob, setPrintJob] = useState(0);

  const scanRef = useRef(null);
  const phoneRef = useRef(null);
  const lookup = useCustomerLookup({ phone, name, setPhone, setName });
  const nameRef = useRef(null);

  // a manual discount is held to the admin's limit (Settings), here and in what is sent
  const cap = settings.maxDiscountPct;
  const sold = editing?.sold ?? null;
  const totals = useMemo(() => buildBill(bill.items, bill.discount, cap, sold), [bill.items, bill.discount, cap, sold]);
  const discount = capDiscount(bill.discount, totals.gross, cap) || undefined;
  // offline, the next number of this counter's own offline series (lib/offline.js); an edited bill keeps its own
  const billNo = editing
    ? editing.billNo
    : (!offline.online && peekOfflineNo(offlineKey(session), location, now)) || billNumber(shop.billPrefix, nextSeq(sales, shop.billPrefix, now), now);
  const credit = exchange ? Math.min(exchange.value, totals.payable) : 0;
  const due = totals.payable - credit;
  useEffect(() => {
    ids.current = { sale: newId(), ret: newId() };
  }, [bill.items, bill.discount, exchange]);
  const inStock = (code) => stockOf(location, code);

  // Print once the receipt for the sale is on the page.
  useEffect(() => {
    if (printJob) printReceipt();
  }, [printJob]);


  const addProduct = (product) => {
    const qty = (bill.items.find((it) => it.code === product.code)?.qty ?? 0) + 1;
    bill.add(product.code);
    const available = inStock(product.code);
    // products from earlier seasons (leftover stock) bill like any other; the note just says so
    const earlier = seasonCount() > 0 && !product.inSeason ? ` · from an earlier season (not in ${SEASON}’s list)` : '';
    const short = qty > available ? ` · only ${Math.max(available, 0)} in stock at ${shop.label}` : '';
    setNotice({ tone: short ? 'warn' : 'ok', text: `Added ${product.name} · qty ${qty}${short}${earlier}` });
  };

  // A scan adds the product wherever the cursor is; off while a dialog is open so the scan goes to that
  // dialog's own field (e.g. finding a bill to return). An unknown code offers to add it as a new product.
  const onScan = (code) => {
    const product = findProduct(code);
    if (product) return addProduct(product);
    setNotice({
      tone: 'error',
      text: `No product with barcode “${code}”.`,
      action: { label: 'Add as new product', run: () => { setNotice(null); setNewProduct({ barcode: code }); } },
    });
  };
  useScanner(onScan, !dialog && !newProduct);

  const setCustomer = (next = {}) => {
    setPhone(next.phone ?? '');
    setName(next.name ?? '');
    setPhoneError('');
    setNameError('');
  };

  const closeDialog = () => {
    setDialog(null);
    requestAnimationFrame(() => scanRef.current?.focus());
  };

  const holdCurrent = (list) =>
    bill.items.length ? [...list, { id: Date.now(), at: new Date().toISOString(), items: bill.items, discount: bill.discount, phone, name }] : list;

  const hold = () => {
    if (!bill.items.length) return;
    setHeld(holdCurrent(held));
    bill.clear();
    setCustomer();
    setNotice({ tone: 'ok', text: 'Bill held · press F9 to recall it' });
  };

  const recall = (id) => {
    const target = held.find((h) => h.id === id);
    if (!target) return;
    setHeld(holdCurrent(held.filter((h) => h.id !== id)));
    bill.load(target.items, target.discount ?? null);
    setUnlocked(false);
    setCustomer(target);
    setNotice({ tone: 'ok', text: 'Held bill recalled' });
    closeDialog();
  };

  const clearBill = () => {
    bill.clear();
    setCustomer();
    setExchange(null);
    setNotice(null);
    scanRef.current?.focus();
  };

  const cancelEdit = () => {
    const { billNo: no } = editing;
    clearBill();
    setNotice({ tone: 'ok', text: `Edit cancelled: ${no} stays as it was.` });
  };

  const openPay = () => {
    if (!totals.count) return;
    const phoneProblem = isValidMobile(phone)
      ? ''
      : phone.trim()
        ? 'Enter a valid 10-digit mobile number'
        : settings.requireMobile
          ? 'Mobile number is required to bill'
          : '';
    const nameProblem = isValidName(name)
      ? ''
      : name.trim()
        ? 'Enter the full name'
        : settings.requireName
          ? 'Customer name is required to bill'
          : '';
    setPhoneError(phoneProblem);
    setNameError(nameProblem);
    if (phoneProblem || nameProblem) {
      (phoneProblem ? phoneRef : nameRef).current?.focus();
      return;
    }
    if (exchange && due <= 0) {
      setPaper('thermal'); // no Collect payment to pick the paper in: the 80mm roll, as on every bill
      return completeSale({ method: 'upi', print: true }); // the credit covers it all
    }
    setDialog('pay');
  };
  const openHeld = () => held.length && setDialog('held');

  const completeSale = async (payment) => {
    if (busy) return;
    setBusy(true);
    const lines = linesOut(totals.lines);
    let sale;
    let note = null;
    try {
      if (editing) {
        sale = await editSale(editing.saleId, { password: editing.password, lines, phone: phoneDigits(phone), name: name.trim(), payment, discount });
      } else if (exchange) {
        const { saleId, lines: back, reason } = exchange;
        const result = await recordReturn({ id: ids.current.ret, saleId, lines: back, reason, exchange: { id: ids.current.sale, lines, payment, discount } });
        sale = result.sale;
        note = result.creditNote;
      } else {
        sale = await recordSale({ id: ids.current.sale, lines, phone: phoneDigits(phone), name: name.trim(), payment, discount });
      }
    } catch (err) {
      setBusy(false);
      setDialog(null);
      setNotice({ tone: 'warn', text: `Not saved: ${err.message} The bill is still here; collect again when ready.` });
      return;
    }
    setBusy(false);
    setLastSale({ ...sale, refund: note?.refund ?? 0, edited: Boolean(editing) });
    bill.clear();
    setCustomer();
    setExchange(null);
    setMethod('cash');
    setNotice(
      sale.offline
        ? { tone: 'warn', text: `No connection to the server: ${sale.billNo} is kept on this counter and goes to the server by itself when the connection is back.` }
        : null,
    );
    setDialog('done');
    setPrintDoc({ sale });
    if (payment.print) setPrintJob((n) => n + 1);
  };

  const refund = async (body) => {
    const { creditNote } = await recordReturn({ id: newId(), ...body });
    setRefunded(creditNote);
    setPrintDoc({ note: creditNote });
    setDialog('refunded');
  };

  const startExchange = (back) => {
    setExchange(back);
    setCustomer({ phone: back.bill.phone, name: back.bill.name });
    setNotice({ tone: 'ok', text: `${inr(back.value)} credit from ${back.bill.billNo}. Scan what the customer takes instead.` });
    closeDialog();
  };

  // A saved bill opened to edit (Sales → Edit bill, after its password): its items with their own discounts (the
  // rupees a line took off, as so much off each of its pieces), its discount and customer go on the counter, and the
  // prices it was billed at stay (sold). A bill already being rung up is put on hold (F9) first.
  const startEdit = (sale, password) => {
    const parked = bill.items.length > 0 && !editing;
    if (parked) setHeld(holdCurrent(held));
    const t = sale.totals;
    bill.edit(
      sale.lines.map((l) => ({ code: l.code, qty: l.qty, ...(l.off > 0 ? { discount: { kind: 'amount', value: l.off / l.qty } } : {}) })),
      t.discount > 0 ? { kind: t.discountKind ?? 'amount', value: t.discountValue || t.discount } : null,
      {
        saleId: sale.id,
        billNo: sale.billNo,
        at: sale.at,
        payable: t.payable,
        password,
        sold: Object.fromEntries(sale.lines.map((l) => [l.code, { code: l.code, name: l.name, price: l.price, mrp: l.mrp, cost: l.cost, gst: l.gst }])),
      },
    );
    setCustomer({ phone: sale.phone, name: sale.name });
    setExchange(null);
    setNotice({ tone: 'ok', text: `${sale.billNo} is open to edit.${parked ? ' The bill in progress was put on hold (F9).' : ''}` });
    setDialog(null);
  };

  // Sent here from Sales history ("Edit bill" on a bill, after its password): open it to edit. An effect, as parking
  // the bill in progress stamps the time; the ref keeps a second run (React's strict mode) from parking it twice.
  const editIntent = useRef(null);
  const onEditIntent = useEffectEvent((edit) => startEdit(edit.sale, edit.password));
  useEffect(() => {
    if (!intent?.edit || editIntent.current === intent.edit) return;
    editIntent.current = intent.edit;
    onEditIntent(intent.edit);
  }, [intent]);

  // Sent here from Sales history ("Exchange" on a bill): start the exchange so staff can scan the swap. Done
  // during render (not an effect) so the counter is already in exchange mode on the first paint. Starts at null
  // (not `intent`) so a fresh mount that already carries the exchange intent still fires once.
  const [lastIntent, setLastIntent] = useState(null);
  if (intent !== lastIntent) {
    setLastIntent(intent);
    if (intent?.exchange) {
      const back = intent.exchange;
      setExchange(back);
      setCustomer({ phone: back.bill.phone, name: back.bill.name });
      setNotice({ tone: 'ok', text: `${inr(back.value)} credit from ${back.bill.billNo}. Scan what the customer takes instead.` });
      setDialog(null);
    }
  }

  const loadQuote = (quote) => {
    // A bill already on the counter is parked on hold (F9) rather than blocking the quotation.
    const parked = bill.items.length > 0;
    if (parked) setHeld(holdCurrent(held));
    bill.load(quote.lines.map((l) => ({ code: l.code, qty: l.qty })));
    setUnlocked(false);
    setCustomer({ phone: quote.phone, name: quote.name });
    setNotice({
      tone: 'ok',
      text: `${quote.quoteNo} loaded for ${quote.name}, at today’s prices.${parked ? ' The bill in progress was put on hold (F9).' : ''}`,
    });
    closeDialog();
  };

  // Move the bill being rung up over to a new quotation: its items (and customer) go to the Quotations screen,
  // and the counter is cleared. The quotation is priced fresh there; manual discounts (the bill's and the lines')
  // don't carry over.
  const toQuotation = () => {
    if (!totals.count || exchange || editing) return;
    const customer = { phone: phoneDigits(phone), name: name.trim() };
    try {
      window.localStorage.setItem(
        billKey(location, 'quote', session?.demo),
        JSON.stringify({ items: bill.items.map(({ code, qty }) => ({ code, qty })), lastCode: null, customer }),
      );
    } catch {
      // ignore storage failures (private browsing, quota, etc.)
    }
    bill.clear();
    setCustomer();
    onNavigate('quotes');
  };

  const onShortcut = useEffectEvent((e) => {
    const keys = {
      F2: () => !dialog && scanRef.current?.focus(),
      F4: () => !dialog && phoneRef.current?.focus(),
      F8: () => !dialog && !editing && hold(),
      F9: () => !dialog && !editing && openHeld(),
      F12: () => !dialog && openPay(),
      Escape: () => dialog && closeDialog(),
    };
    if (!keys[e.key]) return;
    e.preventDefault();
    keys[e.key]();
  });

  useEffect(() => {
    const handler = (e) => onShortcut(e);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  return (
    <>
      {/* On a counter monitor (lg and up) the counter fills the window: only the bill list scrolls.
          Narrower windows stack the order panel under the bill and scroll as a normal page. */}
      <div className="flex min-h-0 flex-1 flex-col print:hidden">
        <PageHeader crumbs={[`${shop.city} · ${shop.area}`, 'Billing']} onMenu={onMenu} />

        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <section aria-label="Bill" className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3 lg:p-4">
            <ScanBar
              inputRef={scanRef}
              onAdd={addProduct}
              onNew={(initial) => {
                setNotice(null);
                setNewProduct(initial);
              }}
              notice={notice}
              onNotice={setNotice}
              inStock={inStock}
            />

            <section className="flex min-h-72 flex-1 flex-col overflow-hidden rounded-2xl border glass lg:min-h-0">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-2">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <h1 className="text-[15px] font-semibold tracking-tight">{editing ? 'Editing bill' : 'Current bill'}</h1>
                  <span className="font-mono text-xs text-ink-3">{billNo}</span>
                  {totals.count > 0 && <span className="text-xs text-ink-3">· {countLabel(totals)}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-0.5">
                  <button type="button" className={toolButton} onClick={() => setDialog('quote')} disabled={!quotes.some((q) => q.location === location) || Boolean(editing)}>
                    <FileText size={15} /> View quotations
                  </button>
                  <button type="button" className={toolButton} onClick={toQuotation} disabled={!totals.count || Boolean(exchange) || Boolean(editing)}>
                    <FilePlus size={15} /> Save as quotation
                  </button>
                  <button type="button" className={toolButton} onClick={() => setDialog('return')} disabled={Boolean(exchange) || Boolean(editing)}>
                    <Undo2 size={15} /> Return / exchange
                  </button>
                  <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
                  <button type="button" className={toolButton} onClick={hold} disabled={!totals.count || Boolean(exchange) || Boolean(editing)}>
                    <Pause size={15} /> Hold <Kbd>F8</Kbd>
                  </button>
                  <button type="button" className={toolButton} onClick={openHeld} disabled={!held.length || Boolean(editing)}>
                    <History size={15} /> Held
                    {held.length > 0 && (
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-raave-red-50 px-1.5 text-[11px] font-semibold text-raave-red-ink">
                        {held.length}
                      </span>
                    )}
                    <Kbd>F9</Kbd>
                  </button>
                  <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
                  <button type="button" className={`${toolButton} enabled:hover:bg-ruby-50! enabled:hover:text-ruby-ink!`} onClick={clearBill} disabled={!totals.count}>
                    <Trash2 size={15} /> Clear
                  </button>
                </div>
              </div>
              {editing && (
                <div className="mx-5 mb-2 rounded-xl bg-warn-50 px-4 py-3 text-warn-ink">
                  <div className="flex items-center gap-2.5">
                    <Pencil size={18} aria-hidden="true" className="shrink-0" />
                    <span className="text-[15px] font-semibold">
                      Editing <span className="font-mono text-sm">{editing.billNo}</span>
                    </span>
                    <button
                      type="button"
                      onClick={cancelEdit}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium hover:bg-white/70"
                    >
                      <X size={15} aria-hidden="true" /> Cancel edit
                    </button>
                  </div>
                  <div className="mt-1 flex flex-col gap-1 pl-[28px] text-[13px] tabular-nums">
                    <div>
                      Made {madeAt.format(new Date(editing.at))} · was <span className="font-semibold">{inr(editing.payable)}</span>
                      {totals.count > 0 && (
                        <>
                          {' '}
                          · now <span className="font-semibold">{inr(totals.payable)}</span>
                        </>
                      )}
                    </div>
                    <div className="text-warn-ink/85">
                      Change the items, then Collect payment for the new total: it replaces the old payment. The bill keeps its number and date.
                    </div>
                    {!totals.count && (
                      <div className="font-medium">A bill needs at least one item. To take everything back, use Return / exchange on the bill in Sales.</div>
                    )}
                  </div>
                </div>
              )}
              {exchange && (
                <div className="mx-5 mb-2 rounded-xl bg-evergreen-50 px-4 py-3 text-evergreen-900">
                  <div className="flex items-center gap-2.5">
                    <Repeat size={19} aria-hidden="true" className="shrink-0" />
                    <span className="text-[15px] font-semibold">Exchange</span>
                    <button
                      type="button"
                      onClick={() => setExchange(null)}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium hover:bg-white/70"
                    >
                      <X size={15} aria-hidden="true" /> Cancel exchange
                    </button>
                  </div>
                  <div className="mt-1 flex flex-col gap-1 pl-[29px] text-[15px] tabular-nums">
                    <div className="text-evergreen-900/90">
                      <span className="font-semibold">{inr(exchange.value)}</span> credit ·{' '}
                      {exchange.lines.reduce((n, l) => n + l.qty, 0)} item(s) back on <span className="font-mono text-sm">{exchange.bill.billNo}</span>
                    </div>
                    {totals.count > 0 && (
                      <div>
                        {due > 0 ? (
                          <>Customer pays <span className="font-semibold">{inr(due)}</span> for this bill</>
                        ) : (
                          <>Refund <span className="font-semibold">{inr(exchange.value - totals.payable)}</span> in cash</>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
              {offline.failed.length > 0 && (
                <div role="alert" className="mx-5 mb-2 rounded-xl bg-ruby-50 px-4 py-3 text-[13px] text-ruby-ink">
                  <div className="font-semibold">The server didn’t accept {offline.failed.length === 1 ? 'a bill' : `${offline.failed.length} bills`} made offline. Tell the admin; {offline.failed.length === 1 ? 'it stays' : 'they stay'} on this counter until sorted.</div>
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {offline.failed.map(({ sale, error }) => (
                      <li key={sale.id}>
                        <span className="font-mono text-xs">{sale.billNo}</span> · {inr(sale.totals.payable)} · {error}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <BillTable
                lines={totals.lines}
                lastCode={bill.lastCode}
                onQty={bill.setQty}
                inStock={inStock}
                onDiscount={bill.setItemDiscount}
                unlocked={discountsOpen}
                onUnlock={() => setUnlocked(true)}
              />
            </section>
          </section>

          <OrderPanel
            bill={totals}
            discount={bill.discount}
            onDiscount={bill.setDiscount}
            phone={phone}
            onPhone={(value) => {
              lookup.changePhone(value);
              setPhoneError('');
            }}
            phoneError={phoneError}
            name={name}
            onName={(value) => {
              lookup.changeName(value);
              setNameError('');
            }}
            nameError={nameError}
            nameRef={nameRef}
            lookup={lookup}
            phoneRef={phoneRef}
            method={method}
            onMethod={setMethod}
            onCollect={openPay}
            unlocked={discountsOpen}
            onUnlock={() => setUnlocked(true)}
          />
        </div>
      </div>

      {dialog === 'pay' && (
        <PaymentDialog
          bill={exchange ? { ...totals, payable: due } : totals}
          billNo={billNo}
          upiId={shop.upiId}
          method={method}
          onMethod={setMethod}
          phone={phone}
          name={name}
          onBack={closeDialog}
          onComplete={completeSale}
        />
      )}
      {dialog === 'held' && (
        <HeldDialog
          held={held}
          onRecall={recall}
          onDiscard={(id) => {
            const rest = held.filter((h) => h.id !== id);
            setHeld(rest);
            if (!rest.length) closeDialog();
          }}
          onClose={closeDialog}
        />
      )}
      {dialog === 'done' && lastSale && (
        <DoneDialog
          sale={lastSale}
          refund={lastSale.refund}
          edited={lastSale.edited}
          onReprint={() => {
            setPrintDoc({ sale: lastSale });
            setPrintJob((n) => n + 1);
          }}
          onNewBill={closeDialog}
        />
      )}
      {dialog === 'quote' && <QuotePickerDialog quotes={quotes} location={location} onPick={loadQuote} onClose={closeDialog} />}
      {dialog === 'return' && (
        <ReturnDialog location={location} sales={sales} findBill={findBill} onRefund={refund} onExchange={startExchange} onClose={closeDialog} />
      )}
      {dialog === 'refunded' && refunded && (
        <Dialog id="refunded" title="Refund in cash" subtitle={`${refunded.returnNo} · against ${refunded.billNo}`} onClose={closeDialog} size="max-w-sm">
          <div className="flex flex-col gap-4 px-6 pb-6">
            <div className="rounded-2xl bg-evergreen-50 px-4 py-3.5 text-center">
              <div className="text-[13px] font-medium text-evergreen-900">Give back</div>
              <div className="text-[34px] leading-tight font-semibold tracking-tight text-evergreen-900 tabular-nums">{inr(refunded.refund)}</div>
              <div className="text-xs text-evergreen-900/80">in cash · the items are back in stock</div>
              {refunded.balanceOff > 0 && (
                <div className="mt-1 text-xs font-medium text-evergreen-900">{inr(refunded.balanceOff)} of the value paid off what was owed on the bill</div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPrintDoc({ note: refunded });
                  setPrintJob((n) => n + 1);
                }}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-line text-[13px] font-medium text-ink-2 hover:bg-mist"
              >
                Print credit note
              </button>
              <button type="button" autoFocus onClick={closeDialog} className="inline-flex h-10 items-center justify-center rounded-xl bg-evergreen-800 text-[13px] font-semibold text-white hover:bg-evergreen-900">
                Done
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {newProduct && (
        <NewProductDialog
          session={session}
          defaultLocation={location}
          initial={newProduct}
          onClose={() => {
            setNewProduct(null);
            requestAnimationFrame(() => scanRef.current?.focus());
          }}
          onDone={(product) => {
            setNewProduct(null);
            addProduct(product);
            requestAnimationFrame(() => scanRef.current?.focus());
          }}
        />
      )}

      {printDoc?.sale && <Receipt sale={printDoc.sale} />}
      {printDoc?.note && <CreditNotePrint note={printDoc.note} />}
    </>
  );
};

export default Counter;
