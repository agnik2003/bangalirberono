const Bill = require('../models/Bill');
const InvoiceItem = require('../models/InvoiceItem');
const Payment = require('../models/Payment');
const Customer = require('../models/Customer');
const Booking = require('../models/Booking');
const Enquiry = require('../models/Enquiry');
const { generateBillPDF } = require('../utils/pdfGenerator');
const { resolveEffectiveBillDate } = require('../utils/dateUtils');
const { trackCustomerInteraction } = require('./customerController');

async function getNextBillNumber(minNum = 1) {
  const existingBills = await Bill.find({}, { billNumber: 1 }).lean();
  let maxNum = 0;
  for (const b of existingBills) {
    if (b.billNumber && b.billNumber.startsWith('BB-')) {
      const n = parseInt(b.billNumber.split('-')[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const nextNum = Math.max(maxNum + 1, minNum);
  return {
    num: nextNum,
    billNumber: `BB-${nextNum.toString().padStart(4, '0')}`,
  };
}

// Download Bill as PDF
exports.downloadBillPDF = async (req, res) => {
  try {
    const billDoc = await Bill.findById(req.params.id);
    if (!billDoc) return res.status(404).json({ success: false, error: 'Bill not found' });

    const items = await InvoiceItem.find({ billId: billDoc._id });
    const payments = await Payment.find({ billId: billDoc._id }).sort({ date: -1 });

    const billObj = billDoc.toObject();
    const billData = {
      ...billObj,
      billDate: resolveEffectiveBillDate(billObj.billDate, payments),
      items,
      payments,
    };
    const pdfBuffer = await generateBillPDF(billData);

    const isDownload = req.query.download === 'true';
    const disposition = isDownload ? 'attachment' : 'inline';

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${disposition}; filename="Invoice_${billDoc.billNumber}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.send(pdfBuffer);
  } catch (err) {
    console.error('PDF download error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.createBill = async (req, res) => {
  try {
    const billData = { ...req.body };
    delete billData.billNumber;
    if (!billData.bookingId || typeof billData.bookingId !== 'string' || !billData.bookingId.trim()) {
      delete billData.bookingId;
    } else {
      const existingBill = await Bill.findOne({ bookingId: billData.bookingId });
      if (existingBill) {
        return res.status(400).json({ success: false, error: 'Bill already exists for this booking.' });
      }
    }

    // Check if duplicate bill already exists for the same customer phone/name and package
    const cleanPhone = (billData.customerPhone || '').trim().replace(/[^\d]/g, '');
    const cleanName = (billData.customerName || '').trim();
    const cleanPackage = (billData.packageName || '').trim();

    if (cleanPackage && (cleanPhone || cleanName)) {
      const matchCriteria = {
        packageName: { $regex: new RegExp(`^${cleanPackage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
      };
      if (cleanPhone.length >= 10) {
        matchCriteria.customerPhone = { $regex: new RegExp(cleanPhone.slice(-10) + '$') };
      } else {
        matchCriteria.customerName = { $regex: new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
      }

      const duplicateBill = await Bill.findOne(matchCriteria);
      if (duplicateBill) {
        return res.status(400).json({
          success: false,
          error: `Bill #${duplicateBill.billNumber} already exists for ${cleanName} on tour "${cleanPackage}". Please open the existing bill to add payments or view details instead of creating a duplicate.`
        });
      }
    }

    let items = billData.items || [];
    let subtotal = 0;

    items.forEach(item => {
      item.amount = (parseFloat(item.quantity) || 0) * (parseFloat(item.rate) || 0);
      subtotal += item.amount;
    });

    let discount = parseFloat(billData.discount) || 0;
    let tax = parseFloat(billData.tax) || 0;

    // Use passed totalAmount as fallback for backward compatibility
    let calculatedTotal = subtotal > 0 ? (subtotal - discount + tax) : (parseFloat(billData.totalAmount) || 0);
    if (calculatedTotal < 0) calculatedTotal = 0;

    let advancePaid = parseFloat(billData.advancePaid) || 0;

    if (calculatedTotal < 0 || advancePaid < 0) {
      return res.status(400).json({ success: false, error: 'Amounts cannot be negative.' });
    }
    if (advancePaid > calculatedTotal) {
      return res.status(400).json({ success: false, error: 'Amount Paid cannot be greater than Total Amount.' });
    }

    let dueAmount = calculatedTotal - advancePaid;
    let paymentStatus = advancePaid === 0 ? 'PENDING' : (advancePaid >= calculatedTotal ? 'PAID' : 'PARTIALLY PAID');

    let newBill = null;
    let billNumber = '';
    let minCandidate = 1;
    for (let attempt = 0; attempt < 5; attempt++) {
      const next = await getNextBillNumber(minCandidate);
      billNumber = next.billNumber;
      newBill = new Bill({
        ...billData,
        totalAmount: calculatedTotal,
        subtotal,
        discount,
        tax,
        advancePaid,
        dueAmount,
        paymentStatus,
        billNumber
      });
      try {
        await newBill.save();
        break;
      } catch (saveErr) {
        if (saveErr && saveErr.code === 11000 && saveErr.keyPattern && saveErr.keyPattern.billNumber && attempt < 4) {
          minCandidate = next.num + 1;
          continue;
        }
        throw saveErr;
      }
    }

    // Save items
    if (items.length > 0) {
      const invoiceItems = items.map(item => ({
        billId: newBill._id,
        description: (item.description && item.description.trim()) ? item.description.trim() : (req.body.packageName || 'Tour Package'),
        quantity: parseFloat(item.quantity) || 0,
        rate: parseFloat(item.rate) || 0,
        amount: item.amount
      }));
      await InvoiceItem.insertMany(invoiceItems);
    }

    // Save initial payment if advancePaid > 0
    if (advancePaid > 0) {
      const initialPayment = new Payment({
        billId: newBill._id,
        amount: advancePaid,
        method: req.body.paymentMethod || 'Cash',
        date: req.body.paymentDate ? new Date(req.body.paymentDate) : new Date(),
        transactionId: req.body.transactionId || '',
        upiId: req.body.upiId || '',
        paymentApp: req.body.paymentApp || '',
        bankName: req.body.bankName || '',
        accountNumber: req.body.accountNumber || '',
        transferType: req.body.transferType || '',
        cardType: req.body.cardType || '',
        cardNetwork: req.body.cardNetwork || '',
        cardLast4: req.body.cardLast4 || '',
        notes: req.body.paymentNotes || 'Initial Advance Payment'
      });
      await initialPayment.save();
    }

    await trackCustomerInteraction({
      name: newBill.customerName,
      phone: newBill.customerPhone,
      email: newBill.customerEmail,
      type: 'Bill',
      details: `Generated bill ${billNumber} for ${newBill.packageName}`,
      newStatus: 'Upcoming Trip'
    });

    res.status(201).json({ success: true, message: 'Bill created', data: newBill });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getBills = async (req, res) => {
  try {
    const [bills, payments] = await Promise.all([
      Bill.find().lean(),
      Payment.find({}, 'billId date').lean(),
    ]);

    const paymentsByBill = new Map();
    for (const p of payments) {
      const key = String(p.billId);
      if (!paymentsByBill.has(key)) paymentsByBill.set(key, []);
      paymentsByBill.get(key).push(p);
    }

    const enriched = bills
      .map(b => ({
        ...b,
        billDate: resolveEffectiveBillDate(b.billDate, paymentsByBill.get(String(b._id)) || []),
      }))
      .sort((a, b) => new Date(b.billDate) - new Date(a.billDate));

    res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getBillById = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill) return res.status(404).json({ success: false, message: 'Not found' });

    const items = await InvoiceItem.find({ billId: bill._id });
    const payments = await Payment.find({ billId: bill._id }).sort({ date: -1 });
    const billObj = bill.toObject();

    res.status(200).json({
      success: true,
      data: {
        ...billObj,
        billDate: resolveEffectiveBillDate(billObj.billDate, payments),
        items,
        payments,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.updateBill = async (req, res) => {
  try {
    const currentBill = await Bill.findById(req.params.id);
    if (!currentBill) return res.status(404).json({ success: false, message: 'Not found' });

    let items = req.body.items;
    let subtotal = 0;

    if (items && Array.isArray(items)) {
      // Recreate items
      await InvoiceItem.deleteMany({ billId: currentBill._id });
      const invoiceItems = items.map(item => {
        const qty = parseFloat(item.quantity) || 0;
        const rate = parseFloat(item.rate) || 0;
        const amt = qty * rate;
        subtotal += amt;
        return {
          billId: currentBill._id,
          description: (item.description && item.description.trim()) ? item.description.trim() : (req.body.packageName || currentBill.packageName || 'Tour Package'),
          quantity: qty,
          rate: rate,
          amount: amt
        };
      });
      if (invoiceItems.length > 0) {
        await InvoiceItem.insertMany(invoiceItems);
      }
    } else {
      subtotal = currentBill.subtotal;
    }

    let discount = req.body.discount !== undefined ? parseFloat(req.body.discount) : currentBill.discount;
    let tax = req.body.tax !== undefined ? parseFloat(req.body.tax) : currentBill.tax;

    let calculatedTotal = subtotal > 0 ? (subtotal - discount + tax) : (req.body.totalAmount !== undefined ? parseFloat(req.body.totalAmount) : currentBill.totalAmount);
    if (calculatedTotal < 0) calculatedTotal = 0;

    let advancePaid = currentBill.advancePaid;
    let dueAmount = calculatedTotal - advancePaid;
    let paymentStatus = advancePaid === 0 ? 'PENDING' : (advancePaid >= calculatedTotal ? 'PAID' : 'PARTIALLY PAID');

    const updateData = { ...req.body };
    delete updateData.billNumber;
    if (!updateData.bookingId || typeof updateData.bookingId !== 'string' || !updateData.bookingId.trim()) {
      delete updateData.bookingId;
    }

    const updatedBill = await Bill.findByIdAndUpdate(req.params.id, {
      ...updateData,
      billDate: req.body.billDate ? new Date(req.body.billDate) : new Date(),
      totalAmount: calculatedTotal,
      subtotal,
      discount,
      tax,
      advancePaid,
      dueAmount,
      paymentStatus
    }, { new: true });

    res.status(200).json({ success: true, message: 'Bill updated', data: updatedBill });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.deleteBill = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill) {
      return res.status(404).json({ success: false, error: 'Bill not found' });
    }

    await Bill.findByIdAndDelete(req.params.id);
    await InvoiceItem.deleteMany({ billId: req.params.id });
    await Payment.deleteMany({ billId: req.params.id });

    // Remove this bill's interaction and clean up customer if they only existed for this bill
    const rawPhone = (bill.customerPhone || '').trim();
    const cleanPhone = rawPhone.replace(/[^\d]/g, '');
    const cleanName = (bill.customerName || '').trim();
    const escapedName = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedPhone = rawPhone.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const phoneRegex = cleanPhone.length >= 10
      ? new RegExp(cleanPhone.slice(-10) + '$')
      : (escapedPhone ? new RegExp(`^${escapedPhone}$`) : null);
    const nameRegex = cleanName ? new RegExp(`^${escapedName}$`, 'i') : null;

    if (phoneRegex || nameRegex) {
      let customer = null;
      if (phoneRegex && nameRegex) {
        customer = await Customer.findOne({ name: nameRegex, phone: phoneRegex });
      }
      if (!customer && phoneRegex) {
        customer = await Customer.findOne({ phone: phoneRegex });
      }
      if (!customer && !phoneRegex && nameRegex) {
        customer = await Customer.findOne({ name: nameRegex });
      }

      if (customer) {
        customer.interactions = (customer.interactions || []).filter(
          int => !(int.type === 'Bill' && int.details && bill.billNumber && int.details.includes(bill.billNumber))
        );

        const billQuery = phoneRegex ? { customerPhone: phoneRegex } : { customerName: nameRegex };
        const personQuery = phoneRegex ? { phone: phoneRegex } : { name: nameRegex };

        const [otherBill, hasBooking, hasEnquiry] = await Promise.all([
          Bill.findOne(billQuery).lean(),
          Booking.findOne(personQuery).lean(),
          Enquiry.findOne(personQuery).lean(),
        ]);

        if (!otherBill && !hasBooking && !hasEnquiry && customer.interactions.length === 0) {
          await Customer.findByIdAndDelete(customer._id);
        } else {
          await customer.save();
        }
      }
    }

    res.status(200).json({ success: true, message: 'Bill deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
