const TicketBill = require('../models/TicketBill');
const { generateTicketBillPDF } = require('../utils/pdfGenerator');
const { resolveEffectiveBillDate } = require('../utils/dateUtils');

async function getNextTicketBillNumber(minNum = 1) {
  const existingNums = await TicketBill.find({}, { billNumber: 1 }).lean();
  let maxNum = 0;
  for (const b of existingNums) {
    if (b.billNumber && b.billNumber.startsWith('TKT-')) {
      const n = parseInt(b.billNumber.split('-')[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const nextNum = Math.max(maxNum + 1, minNum);
  return {
    num: nextNum,
    billNumber: `TKT-${String(nextNum).padStart(4, '0')}`,
  };
}

function normalizeTicketItemsAndTotals(payload) {
  const pricingMode = payload.pricingMode === 'per_head' ? 'per_head' : 'total';
  const baseTicketCost = Math.max(0, parseFloat(payload.baseTicketCost) || 0);
  const adultsCount = Math.max(0, parseInt(payload.adultsCount, 10) || 0);
  const adultFare = Math.max(0, parseFloat(payload.adultFare) || 0);
  const childrenCount = Math.max(0, parseInt(payload.childrenCount, 10) || 0);
  const childFare = Math.max(0, parseFloat(payload.childFare) || 0);
  const infantsCount = Math.max(0, parseInt(payload.infantsCount, 10) || 0);
  const infantFare = Math.max(0, parseFloat(payload.infantFare) || 0);
  const serviceCharge = Math.max(0, parseFloat(payload.serviceCharge) || 0);

  let items = [];
  if (Array.isArray(payload.items) && payload.items.length > 0) {
    items = payload.items
      .map(it => {
        const qty = Math.max(0, parseFloat(it.quantity) || 0);
        const rate = Math.max(0, parseFloat(it.rate) || 0);
        return {
          description: (it.description || '').trim() || `${payload.ticketType || 'Ticket'} Fare`,
          quantity: qty,
          rate,
          amount: qty * rate,
        };
      })
      .filter(it => it.description);
  } else {
    const mode = payload.ticketType || 'Train';
    if (pricingMode === 'total') {
      if (baseTicketCost > 0) {
        const paxParts = [];
        if (adultsCount > 0) paxParts.push(`${adultsCount} ${adultsCount === 1 ? 'Adult' : 'Adults'}`);
        if (childrenCount > 0) paxParts.push(`${childrenCount} ${childrenCount === 1 ? 'Child' : 'Children'}`);
        if (infantsCount > 0) paxParts.push(`${infantsCount} ${infantsCount === 1 ? 'Infant' : 'Infants'}`);
        const paxLabel = paxParts.length ? ` (${paxParts.join(', ')})` : '';
        items.push({ description: `${mode} Ticket Fare${paxLabel}`, quantity: 1, rate: baseTicketCost, amount: baseTicketCost });
      }
    } else {
      if (adultsCount > 0 && adultFare >= 0) {
        items.push({ description: `${mode} Ticket - Adult`, quantity: adultsCount, rate: adultFare, amount: adultsCount * adultFare });
      }
      if (childrenCount > 0 && childFare >= 0) {
        items.push({ description: `${mode} Ticket - Child`, quantity: childrenCount, rate: childFare, amount: childrenCount * childFare });
      }
      if (infantsCount > 0 && infantFare > 0) {
        items.push({ description: `${mode} Ticket - Infant`, quantity: infantsCount, rate: infantFare, amount: infantsCount * infantFare });
      }
    }
    if (serviceCharge > 0) {
      items.push({ description: 'Booking / Service Charge', quantity: 1, rate: serviceCharge, amount: serviceCharge });
    }
  }

  const subtotal = items.reduce((sum, it) => sum + (parseFloat(it.amount) || 0), 0);
  const discount = Math.max(0, parseFloat(payload.discount) || 0);
  const tax = Math.max(0, parseFloat(payload.tax) || 0);
  const fallbackTotal = Math.max(0, parseFloat(payload.totalAmount) || 0);
  const totalAmount = Math.max(0, subtotal > 0 ? subtotal - discount + tax : fallbackTotal);

  return {
    pricingMode,
    baseTicketCost,
    adultsCount,
    adultFare,
    childrenCount,
    childFare,
    infantsCount,
    infantFare,
    serviceCharge,
    items,
    subtotal,
    discount,
    tax,
    totalAmount,
  };
}

function recalculatePaymentFields(ticketBill) {
  const totalPaid = (ticketBill.payments || []).reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);
  const total = parseFloat(ticketBill.totalAmount) || 0;
  const dueAmount = Math.max(0, total - totalPaid);
  const paymentStatus = totalPaid === 0 ? 'PENDING' : (totalPaid >= total && total > 0 ? 'PAID' : 'PARTIALLY PAID');
  ticketBill.advancePaid = totalPaid;
  ticketBill.dueAmount = dueAmount;
  ticketBill.paymentStatus = paymentStatus;
  ticketBill.billDate = new Date();
}

exports.createTicketBill = async (req, res) => {
  try {
    const {
      customerName, customerPhone, customerEmail, customerAddress,
      ticketType, tripMode, fromLocation, toLocation, travelDate, returnDate,
      carrierName, travelClass, pnrNumber, notes, billDate,
    } = req.body;

    if (!customerName || !customerName.trim() || !customerPhone || !customerPhone.trim()) {
      return res.status(400).json({ success: false, error: 'Customer name and phone number are required.' });
    }

    const calc = normalizeTicketItemsAndTotals(req.body);
    const advancePaid = Math.max(0, parseFloat(req.body.advancePaid) || 0);

    if (advancePaid > calc.totalAmount) {
      return res.status(400).json({ success: false, error: 'Amount Paid cannot be greater than Total Amount.' });
    }

    const payments = [];
    if (advancePaid > 0) {
      payments.push({
        amount: advancePaid,
        method: req.body.paymentMethod || 'Cash',
        date: new Date(),
        transactionId: req.body.transactionId || '',
        upiId: req.body.upiId || '',
        paymentApp: req.body.paymentApp || '',
        bankName: req.body.bankName || '',
        accountNumber: req.body.accountNumber || '',
        transferType: req.body.transferType || '',
        cardType: req.body.cardType || '',
        cardNetwork: req.body.cardNetwork || '',
        cardLast4: req.body.cardLast4 || '',
        notes: req.body.paymentNotes || 'Initial Ticket Payment',
      });
    }

    const dueAmount = Math.max(0, calc.totalAmount - advancePaid);
    const paymentStatus = advancePaid === 0 ? 'PENDING' : (advancePaid >= calc.totalAmount && calc.totalAmount > 0 ? 'PAID' : 'PARTIALLY PAID');

    let created = null;
    let minCandidate = 1;
    for (let attempt = 0; attempt < 5; attempt++) {
      const next = await getNextTicketBillNumber(minCandidate);
      try {
        created = await TicketBill.create({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: (customerEmail || '').trim(),
          customerAddress: (customerAddress || '').trim(),
          ticketType: ticketType || 'Train',
          tripMode: tripMode || 'One Way',
          fromLocation: (fromLocation || '').trim(),
          toLocation: (toLocation || '').trim(),
          travelDate: (travelDate || '').trim(),
          returnDate: (returnDate || '').trim(),
          carrierName: (carrierName || '').trim(),
          travelClass: (travelClass || '').trim(),
          pnrNumber: (pnrNumber || '').trim(),
          notes: (notes || '').trim(),
          ...calc,
          advancePaid,
          dueAmount,
          paymentStatus,
          payments,
          billDate: billDate ? new Date(billDate) : new Date(),
          billNumber: next.billNumber,
        });
        break;
      } catch (createErr) {
        if (createErr && createErr.code === 11000 && createErr.keyPattern && createErr.keyPattern.billNumber && attempt < 4) {
          minCandidate = next.num + 1;
          continue;
        }
        throw createErr;
      }
    }

    res.status(201).json({ success: true, message: 'Ticket bill created', data: created });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getTicketBills = async (req, res) => {
  try {
    const bills = await TicketBill.find().lean();
    const enriched = bills
      .map(b => ({
        ...b,
        billDate: resolveEffectiveBillDate(b.billDate, b.payments),
      }))
      .sort((a, b) => new Date(b.billDate) - new Date(a.billDate));
    res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getTicketBillById = async (req, res) => {
  try {
    const bill = await TicketBill.findById(req.params.id).lean();
    if (!bill) return res.status(404).json({ success: false, message: 'Ticket bill not found' });
    res.status(200).json({
      success: true,
      data: { ...bill, billDate: resolveEffectiveBillDate(bill.billDate, bill.payments) },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.updateTicketBill = async (req, res) => {
  try {
    const current = await TicketBill.findById(req.params.id);
    if (!current) return res.status(404).json({ success: false, message: 'Ticket bill not found' });

    const calc = normalizeTicketItemsAndTotals({
      ...current.toObject(),
      ...req.body,
    });

    const totalPaid = (current.payments || []).reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);
    if (totalPaid > calc.totalAmount) {
      return res.status(400).json({ success: false, error: `Total Amount (₹${calc.totalAmount}) cannot be less than already paid amount (₹${totalPaid}).` });
    }

    const fields = [
      'customerName', 'customerPhone', 'customerEmail', 'customerAddress',
      'ticketType', 'tripMode', 'fromLocation', 'toLocation', 'travelDate', 'returnDate',
      'carrierName', 'travelClass', 'pnrNumber', 'notes',
    ];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        current[f] = typeof req.body[f] === 'string' ? req.body[f].trim() : req.body[f];
      }
    }
    current.billDate = req.body.billDate ? new Date(req.body.billDate) : new Date();

    Object.assign(current, calc);
    recalculatePaymentFields(current);
    await current.save();

    res.status(200).json({ success: true, message: 'Ticket bill updated', data: current });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.deleteTicketBill = async (req, res) => {
  try {
    const deleted = await TicketBill.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, error: 'Ticket bill not found' });
    res.status(200).json({ success: true, message: 'Ticket bill deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.addTicketPayment = async (req, res) => {
  try {
    const bill = await TicketBill.findById(req.params.id);
    if (!bill) return res.status(404).json({ success: false, error: 'Ticket bill not found' });

    const amount = parseFloat(req.body.amount) || 0;
    if (amount <= 0) return res.status(400).json({ success: false, error: 'Payment amount must be greater than zero.' });
    if (amount > bill.dueAmount && bill.dueAmount >= 0) {
      return res.status(400).json({ success: false, error: `Payment cannot exceed remaining balance of ₹${bill.dueAmount}.` });
    }

    bill.payments.unshift({
      amount,
      method: req.body.method || 'Cash',
      date: req.body.date ? new Date(req.body.date) : new Date(),
      transactionId: req.body.transactionId || '',
      upiId: req.body.upiId || '',
      paymentApp: req.body.paymentApp || '',
      bankName: req.body.bankName || '',
      accountNumber: req.body.accountNumber || '',
      transferType: req.body.transferType || '',
      cardType: req.body.cardType || '',
      cardNetwork: req.body.cardNetwork || '',
      cardLast4: req.body.cardLast4 || '',
      notes: req.body.notes || '',
    });

    recalculatePaymentFields(bill);
    await bill.save();

    res.status(201).json({ success: true, message: 'Payment added', data: bill });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.updateTicketPayment = async (req, res) => {
  try {
    const bill = await TicketBill.findById(req.params.id);
    if (!bill) return res.status(404).json({ success: false, error: 'Ticket bill not found' });

    const payment = bill.payments.id(req.params.paymentId);
    if (!payment) return res.status(404).json({ success: false, error: 'Payment not found' });

    const newAmount = parseFloat(req.body.amount);
    if (!Number.isFinite(newAmount) || newAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Payment amount must be greater than zero.' });
    }

    const otherPaid = bill.payments.reduce(
      (sum, p) => (String(p._id) === String(req.params.paymentId) ? sum : sum + (parseFloat(p.amount) || 0)),
      0
    );
    if (otherPaid + newAmount > bill.totalAmount) {
      return res.status(400).json({ success: false, error: `Payment would exceed bill total. Max allowed is ₹${bill.totalAmount - otherPaid}.` });
    }

    payment.amount = newAmount;
    if (req.body.method !== undefined) payment.method = req.body.method;
    if (req.body.date !== undefined) payment.date = new Date(req.body.date);
    if (req.body.transactionId !== undefined) payment.transactionId = req.body.transactionId;
    if (req.body.upiId !== undefined) payment.upiId = req.body.upiId;
    if (req.body.paymentApp !== undefined) payment.paymentApp = req.body.paymentApp;
    if (req.body.notes !== undefined) payment.notes = req.body.notes;

    recalculatePaymentFields(bill);
    await bill.save();

    res.status(200).json({ success: true, message: 'Payment updated', data: bill });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.deleteTicketPayment = async (req, res) => {
  try {
    const bill = await TicketBill.findById(req.params.id);
    if (!bill) return res.status(404).json({ success: false, error: 'Ticket bill not found' });

    const payment = bill.payments.id(req.params.paymentId);
    if (!payment) return res.status(404).json({ success: false, error: 'Payment not found' });

    payment.deleteOne();
    recalculatePaymentFields(bill);
    await bill.save();

    res.status(200).json({ success: true, message: 'Payment deleted', data: bill });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.downloadTicketBillPDF = async (req, res) => {
  try {
    const bill = await TicketBill.findById(req.params.id).lean();
    if (!bill) return res.status(404).json({ success: false, error: 'Ticket bill not found' });

    const pdfBuffer = await generateTicketBillPDF({
      ...bill,
      billDate: resolveEffectiveBillDate(bill.billDate, bill.payments),
    });
    const isDownload = req.query.download === 'true';
    const disposition = isDownload ? 'attachment' : 'inline';

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${disposition}; filename="Ticket_Invoice_${bill.billNumber}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.send(pdfBuffer);
  } catch (err) {
    console.error('Ticket PDF download error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
};
