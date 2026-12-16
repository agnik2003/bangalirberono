import { useState, useEffect, useMemo } from 'react';
import { API, authFetch } from '../data/constants';
import {
  X, Plus, Trash2, Printer, FileText, Save, Edit2, ArrowLeft, Loader2,
  Plane, Train, Bus, Users, Baby, AlertCircle, IndianRupee
} from 'lucide-react';
import { formatPaymentDetailsText, getPaymentMethodBadgeClass } from '../utils/paymentUtils';
import DateInput from './DateInput';
import { formatDateDDMMYYYY, formatDisplayDate, getTodayISODate, toLocalISODate } from '../utils/dateUtils';

const inp = "w-full bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 placeholder-slate-400 transition-all";
const Label = ({ children, required }) => (
  <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
    {children} {required && <span className="text-red-500">*</span>}
  </label>
);

const MODE_OPTIONS = [
  { value: 'Flight', label: 'Flight', icon: Plane, activeCls: 'bg-sky-600 text-white border-sky-600 shadow-xs' },
  { value: 'Train', label: 'Train', icon: Train, activeCls: 'bg-indigo-600 text-white border-indigo-600 shadow-xs' },
  { value: 'Bus', label: 'Bus', icon: Bus, activeCls: 'bg-emerald-600 text-white border-emerald-600 shadow-xs' },
];

function isStandardTicketLine(desc = '') {
  return /^(Flight|Train|Bus|Ticket) Ticket/i.test(desc) || desc === 'Booking / Service Charge';
}

export default function TicketBillModal({
  existingTicketBillId = null,
  initialMode = 'view',
  onClose,
  onSaved,
  onShareWhatsApp,
  onShareEmail,
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState(existingTicketBillId ? initialMode : 'edit');
  const [bill, setBill] = useState(null);

  const [form, setForm] = useState({
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    customerAddress: '',
    ticketType: 'Train',
    tripMode: 'One Way',
    fromLocation: '',
    toLocation: '',
    travelDate: '',
    returnDate: '',
    carrierName: '',
    travelClass: '',
    pnrNumber: '',
    pricingMode: 'total', // 'total' = Direct Total Cost | 'per_head' = Adult/Child per-head breakdown
    baseTicketCost: '',
    adultsCount: 1,
    adultFare: '',
    childrenCount: 0,
    childFare: '',
    infantsCount: 0,
    infantFare: '',
    serviceCharge: '',
    discount: 0,
    tax: 0,
    advancePaid: 0,
    paymentMethod: 'UPI',
    transactionId: '',
    upiId: '',
    paymentApp: 'Google Pay',
    bankName: '',
    accountNumber: '',
    transferType: 'IMPS',
    cardType: 'Debit',
    cardNetwork: 'Visa',
    cardLast4: '',
    paymentNotes: '',
    notes: '',
  });

  const [extraItems, setExtraItems] = useState([]);

  // Payment form inside view mode
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    method: 'UPI',
    date: getTodayISODate(),
    transactionId: '',
    upiId: '',
    paymentApp: 'Google Pay',
    bankName: '',
    accountNumber: '',
    transferType: 'IMPS',
    cardType: 'Debit',
    cardNetwork: 'Visa',
    cardLast4: '',
    notes: '',
  });

  const populateFromBill = (data) => {
    const mode = data.ticketType || 'Train';
    const extras = (data.items || [])
      .filter(it => !isStandardTicketLine(it.description))
      .map(it => ({ description: it.description, quantity: it.quantity, rate: it.rate }));

    // Infer pricingMode for older records that didn't explicitly store it
    const inferredMode = data.pricingMode
      || ((parseFloat(data.adultFare) || 0) > 0 || (parseFloat(data.childFare) || 0) > 0 ? 'per_head' : 'total');

    const inferredBaseCost = data.baseTicketCost
      ?? (inferredMode === 'total'
        ? Math.max(0, (parseFloat(data.subtotal) || parseFloat(data.totalAmount) || 0) - (parseFloat(data.serviceCharge) || 0))
        : '');

    setForm(prev => ({
      ...prev,
      customerName: data.customerName || '',
      customerPhone: data.customerPhone || '',
      customerEmail: data.customerEmail || '',
      customerAddress: data.customerAddress || '',
      ticketType: mode,
      tripMode: data.tripMode || 'One Way',
      fromLocation: data.fromLocation || '',
      toLocation: data.toLocation || '',
      travelDate: data.travelDate || '',
      returnDate: data.returnDate || '',
      carrierName: data.carrierName || '',
      travelClass: data.travelClass || '',
      pnrNumber: data.pnrNumber || '',
      pricingMode: inferredMode,
      baseTicketCost: inferredBaseCost,
      adultsCount: data.adultsCount ?? 1,
      adultFare: data.adultFare ?? '',
      childrenCount: data.childrenCount ?? 0,
      childFare: data.childFare ?? '',
      infantsCount: data.infantsCount ?? 0,
      infantFare: data.infantFare ?? '',
      serviceCharge: data.serviceCharge ?? '',
      discount: data.discount || 0,
      tax: data.tax || 0,
      advancePaid: data.advancePaid || 0,
      notes: data.notes || '',
    }));
    setExtraItems(extras);
  };

  const fetchBill = async (id) => {
    setLoading(true);
    try {
      const res = await authFetch(`${API}/ticket-bills/${id}`);
      const data = await res.json();
      if (data.success) {
        setBill(data.data);
        populateFromBill(data.data);
      } else {
        setError(data.message || 'Ticket bill not found');
      }
    } catch {
      setError('Failed to load ticket bill.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (existingTicketBillId) {
      fetchBill(existingTicketBillId);
    }
  }, [existingTicketBillId]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const paxSummaryText = useMemo(() => {
    const a = parseInt(form.adultsCount, 10) || 0;
    const c = parseInt(form.childrenCount, 10) || 0;
    const inf = parseInt(form.infantsCount, 10) || 0;
    const parts = [];
    if (a > 0) parts.push(`${a} ${a === 1 ? 'Adult' : 'Adults'}`);
    if (c > 0) parts.push(`${c} ${c === 1 ? 'Child' : 'Children'}`);
    if (inf > 0) parts.push(`${inf} ${inf === 1 ? 'Infant' : 'Infants'}`);
    return parts.join(', ') || '1 Adult';
  }, [form.adultsCount, form.childrenCount, form.infantsCount]);

  // Auto-build itemized fares from pricingMode + passenger counts + extra custom items
  const computedItems = useMemo(() => {
    const list = [];
    const adults = Math.max(0, parseInt(form.adultsCount, 10) || 0);
    const adultFare = Math.max(0, parseFloat(form.adultFare) || 0);
    const children = Math.max(0, parseInt(form.childrenCount, 10) || 0);
    const childFare = Math.max(0, parseFloat(form.childFare) || 0);
    const infants = Math.max(0, parseInt(form.infantsCount, 10) || 0);
    const infantFare = Math.max(0, parseFloat(form.infantFare) || 0);
    const baseTicketCost = Math.max(0, parseFloat(form.baseTicketCost) || 0);
    const serviceCharge = Math.max(0, parseFloat(form.serviceCharge) || 0);
    const mode = form.ticketType || 'Train';

    if (form.pricingMode === 'total') {
      if (baseTicketCost > 0) {
        const routePart = [form.fromLocation, form.toLocation].filter(Boolean).join(' to ');
        const detail = [routePart, paxSummaryText].filter(Boolean).join(' • ');
        list.push({
          description: `${mode} Ticket Fare${detail ? ` (${detail})` : ''}`,
          quantity: 1,
          rate: baseTicketCost,
          amount: baseTicketCost,
        });
      }
    } else {
      if (adults > 0 && adultFare > 0) {
        list.push({ description: `${mode} Ticket - Adult`, quantity: adults, rate: adultFare, amount: adults * adultFare });
      }
      if (children > 0 && childFare > 0) {
        list.push({ description: `${mode} Ticket - Child`, quantity: children, rate: childFare, amount: children * childFare });
      }
      if (infants > 0 && infantFare > 0) {
        list.push({ description: `${mode} Ticket - Infant`, quantity: infants, rate: infantFare, amount: infants * infantFare });
      }
    }

    if (serviceCharge > 0) {
      list.push({ description: 'Booking / Service Charge', quantity: 1, rate: serviceCharge, amount: serviceCharge });
    }

    for (const ex of extraItems) {
      const q = Math.max(0, parseFloat(ex.quantity) || 0);
      const r = Math.max(0, parseFloat(ex.rate) || 0);
      if ((ex.description || '').trim() || r > 0) {
        list.push({
          description: (ex.description || '').trim() || 'Additional Charge',
          quantity: q,
          rate: r,
          amount: q * r,
        });
      }
    }
    return list;
  }, [
    form.pricingMode, form.baseTicketCost, form.ticketType,
    form.fromLocation, form.toLocation, paxSummaryText,
    form.adultsCount, form.adultFare, form.childrenCount, form.childFare,
    form.infantsCount, form.infantFare, form.serviceCharge, extraItems,
  ]);

  const subtotal = computedItems.reduce((sum, it) => sum + (parseFloat(it.amount) || 0), 0);
  const discountNum = Math.max(0, parseFloat(form.discount) || 0);
  const taxNum = Math.max(0, parseFloat(form.tax) || 0);
  const grandTotal = Math.max(0, subtotal - discountNum + taxNum);
  const paidNum = Math.max(0, parseFloat(form.advancePaid) || 0);
  const dueNum = Math.max(0, grandTotal - paidNum);
  const liveStatus = paidNum === 0 ? 'PENDING' : (paidNum >= grandTotal && grandTotal > 0 ? 'PAID' : 'PARTIALLY PAID');

  const handleSave = async () => {
    setError('');
    if (!form.customerName.trim() || !form.customerPhone.trim()) {
      setError('Customer Name and Phone Number are required.');
      return;
    }
    if (grandTotal <= 0) {
      setError(
        form.pricingMode === 'total'
          ? 'Please enter the Total Ticket Cost (₹) so the bill total is greater than ₹0.'
          : 'Please enter Adult / Child fare amounts so the bill total is greater than ₹0.'
      );
      return;
    }
    if (!bill && paidNum > grandTotal) {
      setError('Amount Paid cannot exceed Total Amount.');
      return;
    }

    setLoading(true);
    try {
      const payload = {
        ...form,
        pricingMode: form.pricingMode,
        baseTicketCost: parseFloat(form.baseTicketCost) || 0,
        adultsCount: parseInt(form.adultsCount, 10) || 0,
        adultFare: parseFloat(form.adultFare) || 0,
        childrenCount: parseInt(form.childrenCount, 10) || 0,
        childFare: parseFloat(form.childFare) || 0,
        infantsCount: parseInt(form.infantsCount, 10) || 0,
        infantFare: parseFloat(form.infantFare) || 0,
        serviceCharge: parseFloat(form.serviceCharge) || 0,
        discount: discountNum,
        tax: taxNum,
        advancePaid: paidNum,
        totalAmount: grandTotal,
        items: computedItems,
      };

      const url = bill ? `${API}/ticket-bills/${bill._id}` : `${API}/ticket-bills`;
      const method = bill ? 'PUT' : 'POST';

      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.error || 'Failed to save ticket bill.');
        return;
      }

      setBill(data.data);
      setViewMode('view');
      if (onSaved) onSaved(data.data);
    } catch {
      setError('Network error while saving ticket bill.');
    } finally {
      setLoading(false);
    }
  };

  // Embedded payment actions
  const openPaymentForm = (existingPay = null) => {
    if (existingPay) {
      setEditingPayment(existingPay);
      setPaymentForm({
        amount: existingPay.amount || '',
        method: existingPay.method || 'UPI',
        date: existingPay.date ? toLocalISODate(existingPay.date) : getTodayISODate(),
        transactionId: existingPay.transactionId || '',
        upiId: existingPay.upiId || '',
        paymentApp: existingPay.paymentApp || 'Google Pay',
        bankName: existingPay.bankName || '',
        accountNumber: existingPay.accountNumber || '',
        transferType: existingPay.transferType || 'IMPS',
        cardType: existingPay.cardType || 'Debit',
        cardNetwork: existingPay.cardNetwork || 'Visa',
        cardLast4: existingPay.cardLast4 || '',
        notes: existingPay.notes || '',
      });
    } else {
      setEditingPayment(null);
      setPaymentForm({
        amount: bill?.dueAmount || '',
        method: 'UPI',
        date: getTodayISODate(),
        transactionId: '',
        upiId: '',
        paymentApp: 'Google Pay',
        bankName: '',
        accountNumber: '',
        transferType: 'IMPS',
        cardType: 'Debit',
        cardNetwork: 'Visa',
        cardLast4: '',
        notes: '',
      });
    }
    setShowPaymentForm(true);
  };

  const savePayment = async () => {
    if (!bill) return;
    setError('');
    setLoading(true);
    try {
      const url = editingPayment
        ? `${API}/ticket-bills/${bill._id}/payments/${editingPayment._id}`
        : `${API}/ticket-bills/${bill._id}/payments`;
      const method = editingPayment ? 'PUT' : 'POST';

      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(paymentForm),
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.error || 'Failed to save payment');
        return;
      }
      setBill(data.data);
      populateFromBill(data.data);
      setShowPaymentForm(false);
      setEditingPayment(null);
      if (onSaved) onSaved(data.data);
    } catch {
      setError('Network error while saving payment');
    } finally {
      setLoading(false);
    }
  };

  const deletePayment = async (paymentId) => {
    if (!bill || !window.confirm('Delete this payment record?')) return;
    setLoading(true);
    try {
      const res = await authFetch(`${API}/ticket-bills/${bill._id}/payments/${paymentId}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setBill(data.data);
        populateFromBill(data.data);
        if (onSaved) onSaved(data.data);
      } else {
        setError(data.error || 'Failed to delete payment');
      }
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  const viewPaxSummary = (() => {
    const src = bill || form;
    const a = parseInt(src.adultsCount, 10) || 0;
    const c = parseInt(src.childrenCount, 10) || 0;
    const inf = parseInt(src.infantsCount, 10) || 0;
    const parts = [];
    if (a > 0) parts.push(`${a} ${a === 1 ? 'Adult' : 'Adults'}`);
    if (c > 0) parts.push(`${c} ${c === 1 ? 'Child' : 'Children'}`);
    if (inf > 0) parts.push(`${inf} ${inf === 1 ? 'Infant' : 'Infants'}`);
    return parts.join(', ') || '1 Adult';
  })();

  // ── EDIT / CREATE MODE ──
  if (viewMode === 'edit') {
    return (
      <div className="fixed inset-0 z-[2000] flex items-start justify-center p-3 sm:p-5 md:p-6 bg-slate-900/60 backdrop-blur-xs overflow-y-auto admin-theme custom-scrollbar">
        <div className="bg-white border border-slate-200 w-full max-w-5xl rounded-2xl shadow-xl overflow-hidden my-auto sm:my-6 flex flex-col max-h-[92vh]">

          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-white sticky top-0 z-20">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => (bill ? setViewMode('view') : onClose())}
                className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-600 hover:text-slate-900 transition-colors"
              >
                <ArrowLeft size={18} />
              </button>
              <div>
                <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                  {bill ? `Edit Ticket Invoice #${bill.billNumber}` : 'Create Ticket Bill'}
                </h2>
                <p className="text-xs text-slate-500 font-medium">
                  Independent Flight, Train &amp; Bus Ticket Billing (with Adult &amp; Child count)
                </p>
              </div>
            </div>
            <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
              <X size={18} />
            </button>
          </div>

          <div className="p-6 space-y-6 overflow-y-auto flex-1 bg-slate-50/60 custom-scrollbar">
            {error && (
              <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-semibold flex items-center gap-2">
                <AlertCircle size={16} className="shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {/* 1. Customer Info */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider border-b border-slate-100 pb-2">
                1. Customer Details
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <Label required>Customer Name</Label>
                  <input name="customerName" value={form.customerName} onChange={handleChange} placeholder="e.g. Rimi Chakraborty" className={inp} />
                </div>
                <div>
                  <Label required>Phone Number</Label>
                  <input name="customerPhone" value={form.customerPhone} onChange={handleChange} placeholder="e.g. 9830012345" className={inp} />
                </div>
                <div>
                  <Label>Email</Label>
                  <input type="email" name="customerEmail" value={form.customerEmail} onChange={handleChange} placeholder="customer@email.com" className={inp} />
                </div>
                <div>
                  <Label>Address / City</Label>
                  <input name="customerAddress" value={form.customerAddress} onChange={handleChange} placeholder="City / Address" className={inp} />
                </div>
              </div>
            </div>

            {/* 2. Ticket Mode, Journey & Passengers */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  2. Ticket, Journey &amp; Passengers
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {MODE_OPTIONS.map(({ value, label, icon: Icon, activeCls }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setForm(prev => ({ ...prev, ticketType: value }))}
                      className={`px-3.5 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-all ${
                        form.ticketType === value ? activeCls : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon size={14} /> {label}
                    </button>
                  ))}
                  <div className="inline-flex p-0.5 bg-slate-100 rounded-lg ml-1">
                    {['One Way', 'Round Trip'].map(tm => (
                      <button
                        key={tm}
                        type="button"
                        onClick={() => setForm(prev => ({ ...prev, tripMode: tm }))}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                          form.tripMode === tm ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                        }`}
                      >
                        {tm}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <Label>From (Origin)</Label>
                  <input name="fromLocation" value={form.fromLocation} onChange={handleChange} placeholder={form.ticketType === 'Flight' ? 'e.g. Kolkata (CCU)' : 'e.g. Howrah'} className={inp} />
                </div>
                <div>
                  <Label>To (Destination)</Label>
                  <input name="toLocation" value={form.toLocation} onChange={handleChange} placeholder={form.ticketType === 'Flight' ? 'e.g. Delhi (DEL)' : 'e.g. New Delhi'} className={inp} />
                </div>
                <div>
                  <Label>Travel Date</Label>
                  <DateInput name="travelDate" value={form.travelDate} onChange={handleChange} className={inp} />
                </div>
                {form.tripMode === 'Round Trip' ? (
                  <div>
                    <Label>Return Date</Label>
                    <DateInput name="returnDate" value={form.returnDate} onChange={handleChange} className={inp} />
                  </div>
                ) : (
                  <div>
                    <Label>{form.ticketType === 'Flight' ? 'Airline / Flight No' : form.ticketType === 'Train' ? 'Train Name / No' : 'Bus Operator / No'}</Label>
                    <input name="carrierName" value={form.carrierName} onChange={handleChange} placeholder={form.ticketType === 'Flight' ? 'e.g. IndiGo 6E-204' : form.ticketType === 'Train' ? 'e.g. Rajdhani 12301' : 'e.g. SBSTC Volvo'} className={inp} />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {form.tripMode === 'Round Trip' && (
                  <div>
                    <Label>{form.ticketType === 'Flight' ? 'Airline / Flight No' : form.ticketType === 'Train' ? 'Train Name / No' : 'Bus Operator / No'}</Label>
                    <input name="carrierName" value={form.carrierName} onChange={handleChange} placeholder="Carrier / Number" className={inp} />
                  </div>
                )}
                <div>
                  <Label>Class / Seat Type</Label>
                  <input name="travelClass" value={form.travelClass} onChange={handleChange} placeholder={form.ticketType === 'Flight' ? 'Economy / Business' : form.ticketType === 'Train' ? 'SL / 3AC / 2AC / CC' : 'AC Sleeper / Seater'} className={inp} />
                </div>
                <div>
                  <Label>PNR / Ticket No</Label>
                  <input name="pnrNumber" value={form.pnrNumber} onChange={handleChange} placeholder="Optional PNR" className={inp} />
                </div>
                <div className={form.tripMode === 'Round Trip' ? '' : 'sm:col-span-1 lg:col-span-2'}>
                  <Label>Notes (Optional)</Label>
                  <input name="notes" value={form.notes} onChange={handleChange} placeholder="Boarding point, luggage note..." className={inp} />
                </div>
              </div>

              {/* Passenger Counts (Adults, Children, Infants) */}
              <div className="pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <Users size={14} className="text-indigo-600" /> Number of Passengers
                  </span>
                  <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full">
                    {paxSummaryText}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Users size={14} className="text-indigo-600" /> Adults
                    </span>
                    <input type="number" min="0" name="adultsCount" value={form.adultsCount} onChange={handleChange} className="w-20 text-center bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-sm font-bold text-slate-900" />
                  </div>
                  <div className="flex items-center justify-between gap-3 bg-amber-50/60 border border-amber-200 rounded-xl px-3.5 py-2.5">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Baby size={14} className="text-amber-600" /> Children
                    </span>
                    <input type="number" min="0" name="childrenCount" value={form.childrenCount} onChange={handleChange} className="w-20 text-center bg-white border border-amber-200 rounded-lg px-2 py-1.5 text-sm font-bold text-slate-900" />
                  </div>
                  <div className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                    <span className="text-xs font-bold text-slate-700">Infants (Optional)</span>
                    <input type="number" min="0" name="infantsCount" value={form.infantsCount} onChange={handleChange} className="w-20 text-center bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-sm font-bold text-slate-900" />
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Ticket Cost & Billing Breakdown */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <IndianRupee size={14} className="text-emerald-600" /> 3. Ticket Cost &amp; Fare Calculation
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Enter one combined ticket cost or split fares per Adult / Child
                  </p>
                </div>

                {/* Pricing Mode Toggle */}
                <div className="inline-flex p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setForm(p => ({ ...p, pricingMode: 'total' }))}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${
                      form.pricingMode === 'total' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Direct Total Cost
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm(p => ({ ...p, pricingMode: 'per_head' }))}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${
                      form.pricingMode === 'per_head' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Per-Passenger Fare
                  </button>
                </div>
              </div>

              {form.pricingMode === 'total' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-200">
                    <Label required>Total Ticket Cost (₹) — for {paxSummaryText}</Label>
                    <input
                      type="number"
                      min="0"
                      name="baseTicketCost"
                      value={form.baseTicketCost}
                      onChange={handleChange}
                      placeholder="e.g. 4500"
                      className="w-full bg-white border-2 border-indigo-300 rounded-lg px-3.5 py-2.5 text-base font-extrabold text-slate-900 focus:outline-none focus:border-indigo-600"
                    />
                    <p className="text-[11px] text-indigo-700/80 font-medium mt-1.5">
                      Combined ticket fare for all {paxSummaryText}
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <Label>Service / Booking Charge (₹) (Optional)</Label>
                    <input
                      type="number"
                      min="0"
                      name="serviceCharge"
                      value={form.serviceCharge}
                      onChange={handleChange}
                      placeholder="e.g. 300"
                      className={inp}
                    />
                    <p className="text-[11px] text-slate-500 font-medium mt-1.5">
                      Added as &ldquo;Booking / Service Charge&rdquo; on the invoice
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex justify-between text-xs font-bold text-slate-800">
                      <span>Adult Fare ({form.adultsCount || 0}×)</span>
                      <span className="text-indigo-700">₹{((parseInt(form.adultsCount, 10) || 0) * (parseFloat(form.adultFare) || 0)).toLocaleString('en-IN')}</span>
                    </div>
                    <Label>Rate per Adult (₹)</Label>
                    <input type="number" min="0" name="adultFare" value={form.adultFare} onChange={handleChange} placeholder="0" className={inp} />
                  </div>

                  <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2">
                    <div className="flex justify-between text-xs font-bold text-slate-800">
                      <span>Child Fare ({form.childrenCount || 0}×)</span>
                      <span className="text-amber-700">₹{((parseInt(form.childrenCount, 10) || 0) * (parseFloat(form.childFare) || 0)).toLocaleString('en-IN')}</span>
                    </div>
                    <Label>Rate per Child (₹)</Label>
                    <input type="number" min="0" name="childFare" value={form.childFare} onChange={handleChange} placeholder="0" className={inp} />
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex justify-between text-xs font-bold text-slate-700">
                      <span>Infant Fare ({form.infantsCount || 0}×)</span>
                      <span>₹{((parseInt(form.infantsCount, 10) || 0) * (parseFloat(form.infantFare) || 0)).toLocaleString('en-IN')}</span>
                    </div>
                    <Label>Rate per Infant (₹)</Label>
                    <input type="number" min="0" name="infantFare" value={form.infantFare} onChange={handleChange} placeholder="0" className={inp} />
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <span className="text-xs font-bold text-slate-700 block">Service Charge</span>
                    <Label>Booking / Service Fee (₹)</Label>
                    <input type="number" min="0" name="serviceCharge" value={form.serviceCharge} onChange={handleChange} placeholder="0" className={inp} />
                  </div>
                </div>
              )}

              {/* Extra Custom Line Items */}
              <div className="pt-2 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Extra Line Items (Optional — Seat, Meal, Baggage)</span>
                  <button
                    type="button"
                    onClick={() => setExtraItems(prev => [...prev, { description: '', quantity: 1, rate: '' }])}
                    className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                  >
                    <Plus size={14} /> Add Extra Item
                  </button>
                </div>
                {extraItems.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      placeholder="Description (e.g. Seat Selection / Extra Baggage)"
                      value={it.description}
                      onChange={e => setExtraItems(prev => prev.map((x, i) => i === idx ? { ...x, description: e.target.value } : x))}
                      className={`${inp} col-span-6`}
                    />
                    <input
                      type="number"
                      min="1"
                      placeholder="Qty"
                      value={it.quantity}
                      onChange={e => setExtraItems(prev => prev.map((x, i) => i === idx ? { ...x, quantity: e.target.value } : x))}
                      className={`${inp} col-span-2`}
                    />
                    <input
                      type="number"
                      min="0"
                      placeholder="Rate (₹)"
                      value={it.rate}
                      onChange={e => setExtraItems(prev => prev.map((x, i) => i === idx ? { ...x, rate: e.target.value } : x))}
                      className={`${inp} col-span-3`}
                    />
                    <button
                      type="button"
                      onClick={() => setExtraItems(prev => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 p-2 text-slate-400 hover:text-red-600 flex justify-center"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Financial Summary */}
              <div className="flex flex-col md:flex-row justify-between gap-4 pt-3 border-t border-slate-100">
                <div className="flex-1 bg-slate-50 rounded-xl p-3 border border-slate-200/80 text-xs space-y-1">
                  <p className="font-bold text-slate-500 uppercase text-[10px] tracking-wider">Invoice Line Items Preview</p>
                  {computedItems.length === 0 ? (
                    <p className="text-slate-400 italic">Enter ticket cost above to preview invoice items...</p>
                  ) : (
                    computedItems.map((it, i) => (
                      <div key={i} className="flex justify-between text-slate-700 font-medium">
                        <span className="truncate pr-2">{it.description} ({it.quantity} × ₹{(it.rate || 0).toLocaleString('en-IN')})</span>
                        <span className="font-bold text-slate-900 shrink-0">₹{(it.amount || 0).toLocaleString('en-IN')}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="w-full md:w-80 space-y-2 text-xs">
                  <div className="flex justify-between font-semibold text-slate-600">
                    <span>Subtotal</span>
                    <span>₹{subtotal.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600 font-semibold">
                    <span>Discount (₹)</span>
                    <input
                      type="number"
                      min="0"
                      name="discount"
                      value={form.discount}
                      onChange={handleChange}
                      className="w-28 text-right bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold"
                    />
                  </div>
                  <div className="flex justify-between items-center text-slate-600 font-semibold">
                    <span>Tax / GST (₹)</span>
                    <input
                      type="number"
                      min="0"
                      name="tax"
                      value={form.tax}
                      onChange={handleChange}
                      className="w-28 text-right bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold"
                    />
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t-2 border-slate-900 font-bold text-sm text-slate-900">
                    <span>TOTAL BILL</span>
                    <span className="text-lg font-extrabold text-indigo-700">₹{grandTotal.toLocaleString('en-IN')}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. Payment Details (only on create; in edit mode payments are managed in View Mode) */}
            {!bill && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">4. Record Payment</h3>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                    liveStatus === 'PAID' ? 'bg-emerald-100 text-emerald-800' :
                      liveStatus === 'PARTIALLY PAID' ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-600'
                  }`}>
                    {liveStatus}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <Label>Amount Received (₹)</Label>
                      {grandTotal > 0 && (
                        <button
                          type="button"
                          onClick={() => setForm(p => ({ ...p, advancePaid: grandTotal }))}
                          className="text-[11px] font-bold text-indigo-600 hover:underline"
                        >
                          Full Pay (₹{grandTotal.toLocaleString('en-IN')})
                        </button>
                      )}
                    </div>
                    <input type="number" min="0" name="advancePaid" value={form.advancePaid} onChange={handleChange} className={inp} placeholder="0" />
                  </div>
                  <div>
                    <Label>Payment Method</Label>
                    <select name="paymentMethod" value={form.paymentMethod} onChange={handleChange} className={inp}>
                      <option value="UPI">UPI</option>
                      <option value="Cash">Cash</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Card">Card</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <Label>Payment Notes (Optional)</Label>
                    <input name="paymentNotes" value={form.paymentNotes} onChange={handleChange} placeholder="e.g. Received at office" className={inp} />
                  </div>
                </div>

                {form.paymentMethod === 'UPI' && (
                  <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <Label>UPI App</Label>
                      <select name="paymentApp" value={form.paymentApp} onChange={handleChange} className={inp}>
                        <option value="Google Pay">Google Pay (GPay)</option>
                        <option value="PhonePe">PhonePe</option>
                        <option value="Paytm">Paytm</option>
                        <option value="BHIM UPI">BHIM UPI</option>
                        <option value="Amazon Pay">Amazon Pay</option>
                        <option value="Other UPI">Other UPI</option>
                      </select>
                    </div>
                    <div>
                      <Label>UPI ID</Label>
                      <input name="upiId" value={form.upiId} onChange={handleChange} placeholder="customer@upi" className={inp} />
                    </div>
                    <div>
                      <Label>UTR / Ref No</Label>
                      <input name="transactionId" value={form.transactionId} onChange={handleChange} placeholder="12-digit UTR No" className={inp} />
                    </div>
                  </div>
                )}

                {form.paymentMethod === 'Bank Transfer' && (
                  <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <Label>Bank Name</Label>
                      <input name="bankName" value={form.bankName} onChange={handleChange} placeholder="e.g. SBI, HDFC" className={inp} />
                    </div>
                    <div>
                      <Label>Transfer Type</Label>
                      <select name="transferType" value={form.transferType} onChange={handleChange} className={inp}>
                        <option value="IMPS">IMPS</option>
                        <option value="NEFT">NEFT</option>
                        <option value="RTGS">RTGS</option>
                      </select>
                    </div>
                    <div>
                      <Label>A/C or Ref</Label>
                      <input name="accountNumber" value={form.accountNumber} onChange={handleChange} placeholder="Account or Ref" className={inp} />
                    </div>
                    <div>
                      <Label>UTR / Ref No</Label>
                      <input name="transactionId" value={form.transactionId} onChange={handleChange} placeholder="UTR / Ref No" className={inp} />
                    </div>
                  </div>
                )}

                {form.paymentMethod === 'Card' && (
                  <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <Label>Network</Label>
                      <select name="cardNetwork" value={form.cardNetwork} onChange={handleChange} className={inp}>
                        <option value="Visa">Visa</option>
                        <option value="Mastercard">Mastercard</option>
                        <option value="RuPay">RuPay</option>
                      </select>
                    </div>
                    <div>
                      <Label>Last 4 Digits</Label>
                      <input name="cardLast4" maxLength={4} value={form.cardLast4} onChange={handleChange} placeholder="1234" className={inp} />
                    </div>
                    <div>
                      <Label>Auth / Txn Code</Label>
                      <input name="transactionId" value={form.transactionId} onChange={handleChange} placeholder="Auth Code" className={inp} />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg text-xs font-semibold text-slate-700">
                  <span>Total: <strong>₹{grandTotal.toLocaleString('en-IN')}</strong></span>
                  <span>Paid: <strong className="text-emerald-700">₹{paidNum.toLocaleString('en-IN')}</strong></span>
                  <span>Balance Due: <strong className="text-orange-700">₹{dueNum.toLocaleString('en-IN')}</strong></span>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between px-6 py-4 bg-white border-t border-slate-200 sticky bottom-0 z-20">
            <button
              type="button"
              onClick={() => (bill ? setViewMode('view') : onClose())}
              className="py-2.5 px-4 rounded-xl border border-slate-200 font-semibold text-xs text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={loading}
              className="py-2.5 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-2 disabled:opacity-60 shadow-xs"
            >
              {loading ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              {bill ? 'Save Ticket Bill Changes' : 'Create Ticket Bill'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── VIEW MODE ──
  if (!bill) {
    return (
      <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs">
        <div className="bg-white rounded-2xl p-8 flex items-center gap-3 text-sm font-semibold text-slate-700">
          <Loader2 size={18} className="animate-spin text-indigo-600" /> Loading ticket invoice...
        </div>
      </div>
    );
  }

  const routeStr = [bill.fromLocation, bill.toLocation].filter(Boolean).join(' → ') || 'N/A';

  return (
    <div className="fixed inset-0 z-[2000] flex items-start justify-center p-3 sm:p-5 md:p-6 bg-slate-900/60 backdrop-blur-xs overflow-y-auto admin-theme custom-scrollbar">
      <div className="bg-white border border-slate-200 w-full max-w-5xl rounded-2xl shadow-xl overflow-hidden my-auto sm:my-6 flex flex-col max-h-[92vh]">

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-white sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-600"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h2 className="text-lg font-bold text-slate-900">TICKET INVOICE #{bill.billNumber}</h2>
              <p className="text-xs text-slate-500 font-medium">
                Issued on {formatDateDDMMYYYY(bill.billDate)} • {bill.ticketType}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto flex-1 bg-slate-50/50 custom-scrollbar">
          {error && <div className="p-3.5 bg-red-50 text-red-700 rounded-xl font-medium text-xs">{error}</div>}

          {/* Quick Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <div>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">Customer</p>
              <p className="font-bold text-base text-slate-900">{bill.customerName}</p>
              <p className="text-xs font-medium text-slate-500 mt-0.5">📞 {bill.customerPhone}</p>
              {bill.customerEmail && <p className="text-xs text-slate-400">✉️ {bill.customerEmail}</p>}
            </div>
            <div>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">Journey ({bill.ticketType} • {bill.tripMode || 'One Way'})</p>
              <p className="font-bold text-base text-slate-900">{routeStr}</p>
              <p className="text-xs font-medium text-slate-500 mt-0.5">
                Date: {formatDisplayDate(bill.travelDate, 'Flexible')}
                {bill.tripMode === 'Round Trip' && bill.returnDate ? ` • Return: ${formatDisplayDate(bill.returnDate, '')}` : ''}
              </p>
              <p className="text-xs font-bold text-indigo-700 mt-0.5">{viewPaxSummary}</p>
              {(bill.carrierName || bill.pnrNumber || bill.travelClass) && (
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {[bill.carrierName, bill.travelClass, bill.pnrNumber ? `PNR: ${bill.pnrNumber}` : ''].filter(Boolean).join(' • ')}
                </p>
              )}
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">Status</p>
              <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold tracking-wider uppercase ${
                bill.paymentStatus === 'PAID' ? 'bg-emerald-100 text-emerald-800' :
                  bill.paymentStatus === 'PENDING' ? 'bg-orange-100 text-orange-800' : 'bg-blue-100 text-blue-800'
              }`}>
                {bill.paymentStatus}
              </span>
            </div>
          </div>

          {/* Line Items */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider border-b pb-2">Ticket Fare Breakdown</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs whitespace-nowrap">
                <thead className="text-[11px] font-bold text-slate-400 uppercase bg-slate-50">
                  <tr>
                    <th className="px-4 py-2.5 rounded-l-lg">Description</th>
                    <th className="px-4 py-2.5">Qty</th>
                    <th className="px-4 py-2.5">Rate</th>
                    <th className="px-4 py-2.5 text-right rounded-r-lg">Amount</th>
                  </tr>
                </thead>
                <tbody className="font-semibold text-slate-700 divide-y divide-slate-100">
                  {bill.items?.map((item, i) => (
                    <tr key={i}>
                      <td className="px-4 py-3 text-slate-900 font-bold">{item.description}</td>
                      <td className="px-4 py-3">{item.quantity}</td>
                      <td className="px-4 py-3">₹{(item.rate || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-3 text-right font-bold">₹{(item.amount || 0).toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-2">
              <div className="w-72 space-y-1.5 text-xs">
                <div className="flex justify-between font-semibold text-slate-500">
                  <span>Subtotal</span>
                  <span>₹{(bill.subtotal || 0).toLocaleString('en-IN')}</span>
                </div>
                {bill.discount > 0 && (
                  <div className="flex justify-between font-semibold text-slate-500">
                    <span>Discount</span>
                    <span>- ₹{(bill.discount || 0).toLocaleString('en-IN')}</span>
                  </div>
                )}
                {bill.tax > 0 && (
                  <div className="flex justify-between font-semibold text-slate-500">
                    <span>Tax</span>
                    <span>+ ₹{(bill.tax || 0).toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm text-slate-900 border-t pt-1.5">
                  <span>TOTAL BILL</span>
                  <span className="text-indigo-700 font-extrabold">₹{(bill.totalAmount || 0).toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Payment Summary */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-4">Payment Summary</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
              <div className="pt-2 sm:pt-0">
                <p className="text-[11px] font-bold text-slate-400 uppercase">Total Bill</p>
                <p className="text-xl font-bold text-slate-900 mt-1">₹{(bill.totalAmount || 0).toLocaleString('en-IN')}</p>
              </div>
              <div className="pt-2 sm:pt-0">
                <p className="text-[11px] font-bold text-slate-400 uppercase">Total Paid</p>
                <p className="text-xl font-bold text-emerald-600 mt-1">₹{(bill.advancePaid || 0).toLocaleString('en-IN')}</p>
              </div>
              <div className="pt-2 sm:pt-0">
                <p className="text-[11px] font-bold text-slate-400 uppercase">Balance Due</p>
                <p className="text-xl font-bold text-orange-600 mt-1">₹{(bill.dueAmount || 0).toLocaleString('en-IN')}</p>
              </div>
            </div>
          </div>

          {/* Payment History */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Payment History</h3>
              {bill.dueAmount > 0 && (
                <button
                  onClick={() => openPaymentForm()}
                  className="text-xs font-bold bg-indigo-600 text-white px-3 py-1.5 rounded-lg flex items-center gap-1 hover:bg-indigo-700"
                >
                  <Plus size={14} /> Add Payment
                </button>
              )}
            </div>

            {showPaymentForm && (
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                  <h4 className="text-xs font-bold text-slate-800 uppercase">{editingPayment ? 'Edit Payment' : 'Add Payment'}</h4>
                  <span className="text-xs font-semibold text-slate-500">Due: <strong className="text-orange-600">₹{(bill.dueAmount || 0).toLocaleString('en-IN')}</strong></span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label required>Amount (₹)</Label>
                    <input type="number" value={paymentForm.amount} onChange={e => setPaymentForm({ ...paymentForm, amount: e.target.value })} className={inp} />
                  </div>
                  <div>
                    <Label required>Method</Label>
                    <select value={paymentForm.method} onChange={e => setPaymentForm({ ...paymentForm, method: e.target.value })} className={inp}>
                      <option value="UPI">UPI</option>
                      <option value="Cash">Cash</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Card">Card</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <Label required>Date</Label>
                    <DateInput value={paymentForm.date} onChange={e => setPaymentForm({ ...paymentForm, date: e.target.value })} className={inp} />
                  </div>
                </div>
                {paymentForm.method === 'UPI' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-white rounded-lg border border-slate-200">
                    <div>
                      <Label>UPI App</Label>
                      <select value={paymentForm.paymentApp} onChange={e => setPaymentForm({ ...paymentForm, paymentApp: e.target.value })} className={inp}>
                        <option value="Google Pay">Google Pay</option>
                        <option value="PhonePe">PhonePe</option>
                        <option value="Paytm">Paytm</option>
                        <option value="BHIM UPI">BHIM UPI</option>
                        <option value="Other">Other UPI</option>
                      </select>
                    </div>
                    <div>
                      <Label>UPI ID</Label>
                      <input value={paymentForm.upiId} onChange={e => setPaymentForm({ ...paymentForm, upiId: e.target.value })} className={inp} placeholder="customer@upi" />
                    </div>
                    <div>
                      <Label>UTR / Ref</Label>
                      <input value={paymentForm.transactionId} onChange={e => setPaymentForm({ ...paymentForm, transactionId: e.target.value })} className={inp} placeholder="UTR No" />
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Ref / Txn ID</Label>
                    <input value={paymentForm.transactionId} onChange={e => setPaymentForm({ ...paymentForm, transactionId: e.target.value })} className={inp} placeholder="Ref / Txn ID" />
                  </div>
                  <div>
                    <Label>Notes</Label>
                    <input value={paymentForm.notes} onChange={e => setPaymentForm({ ...paymentForm, notes: e.target.value })} className={inp} placeholder="Optional notes" />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => { setShowPaymentForm(false); setEditingPayment(null); }} className="py-1.5 px-3 bg-white border border-slate-200 font-semibold rounded-lg text-slate-600 text-xs">Cancel</button>
                  <button type="button" onClick={savePayment} disabled={loading} className="py-1.5 px-4 bg-indigo-600 text-white font-semibold rounded-lg text-xs">Save Payment</button>
                </div>
              </div>
            )}

            {!bill.payments || bill.payments.length === 0 ? (
              <div className="text-center py-4 text-slate-400 font-medium text-xs">No payments recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="text-[11px] font-bold text-slate-400 uppercase border-b">
                    <tr>
                      <th className="pb-2 w-24">Date</th>
                      <th className="pb-2 w-28">Method</th>
                      <th className="pb-2">Details</th>
                      <th className="pb-2 font-bold text-slate-900 text-right w-28">Amount</th>
                      <th className="pb-2 text-right w-16">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {bill.payments.map((p, i) => (
                      <tr key={p._id || i} className="hover:bg-slate-50">
                        <td className="py-2.5 text-slate-600">{formatDateDDMMYYYY(p.date)}</td>
                        <td className="py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getPaymentMethodBadgeClass(p.method)}`}>{p.method}</span>
                        </td>
                        <td className="py-2.5 text-slate-500">{formatPaymentDetailsText(p)}</td>
                        <td className="py-2.5 text-right font-bold text-emerald-600">₹{(p.amount || 0).toLocaleString('en-IN')}</td>
                        <td className="py-2.5 text-right">
                          <div className="flex justify-end gap-1">
                            <button onClick={() => openPaymentForm(p)} className="p-1 text-slate-400 hover:text-indigo-600 rounded"><Edit2 size={13} /></button>
                            <button onClick={() => deletePayment(p._id)} className="p-1 text-slate-400 hover:text-red-600 rounded"><Trash2 size={13} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Action Row */}
          <div className="flex flex-wrap justify-between gap-3 pt-4 border-t border-slate-200">
            <button
              onClick={() => setViewMode('edit')}
              className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 text-xs flex items-center gap-1.5"
            >
              <Edit2 size={14} /> Edit Ticket Bill
            </button>
            <div className="flex flex-wrap gap-2">
              {onShareWhatsApp && (
                <button
                  onClick={() => onShareWhatsApp(bill)}
                  className="px-4 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold text-xs flex items-center gap-1.5"
                >
                  📱 WhatsApp
                </button>
              )}
              {onShareEmail && (
                <button
                  onClick={() => onShareEmail(bill)}
                  className="px-4 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-semibold text-xs flex items-center gap-1.5"
                >
                  ✉️ Email
                </button>
              )}
              <a
                href={`${API}/ticket-bills/${bill._id}/pdf`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center gap-1.5"
              >
                <FileText size={14} /> PDF
              </a>
              <button
                onClick={() => window.open('/admin/ticket-bill/' + bill._id, '_blank')}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-xs"
              >
                <Printer size={14} /> Print Invoice
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
