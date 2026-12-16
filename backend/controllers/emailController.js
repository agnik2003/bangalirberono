const nodemailer = require('nodemailer');
const { generateBillPDF, generateWithPDFKit, generateTicketWithPDFKit, generateTicketBillPDF, formatTicketPassengers } = require('../utils/pdfGenerator');
const { formatDateDDMMYYYY, formatDisplayDate, resolveEffectiveBillDate } = require('../utils/dateUtils');
const Bill = require('../models/Bill');
const TicketBill = require('../models/TicketBill');
const InvoiceItem = require('../models/InvoiceItem');
const Payment = require('../models/Payment');

let cachedTransporter = null;
let cachedTransporterKey = '';

function getSmtpConfig() {
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
  const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
  return { smtpUser, smtpPass, smtpHost, smtpPort };
}

function getTransporter() {
  const { smtpUser, smtpPass, smtpHost, smtpPort } = getSmtpConfig();
  if (!smtpUser || !smtpPass) return null;

  const key = `${smtpHost}:${smtpPort}:${smtpUser}:${smtpPass}`;
  if (cachedTransporter && cachedTransporterKey === key) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: { user: smtpUser, pass: smtpPass },
  });
  cachedTransporter.on('error', (err) => {
    console.warn('SMTP pool error, resetting transporter:', err.message);
    cachedTransporter = null;
    cachedTransporterKey = '';
  });
  cachedTransporterKey = key;
  return cachedTransporter;
}

async function sendMailWithRetry(mailOptions) {
  const transporter = getTransporter();
  try {
    return await transporter.sendMail(mailOptions);
  } catch (err) {
    const isTransient = err && (err.code === 'ECONNECTION' || err.code === 'ECONNRESET' || err.code === 'ETIMEDOUT' || /closed|socket/i.test(err.message || ''));
    if (!isTransient) throw err;
    cachedTransporter = null;
    cachedTransporterKey = '';
    return await getTransporter().sendMail(mailOptions);
  }
}

// Send bill via Email
exports.sendBillEmail = async (req, res) => {
  try {
    const { toEmail, bill } = req.body;

    if (!toEmail || !bill) {
      return res.json({ success: false, error: 'Email and bill data are required.' });
    }

    const { smtpUser } = getSmtpConfig();
    const transporter = getTransporter();

    if (!transporter) {
      return res.json({ success: false, error: 'Email credentials not configured. Please add SMTP_USER and SMTP_PASS to your .env file.' });
    }

    // Fetch full bill items & payments in parallel so both HTML body and PDF are complete
    let fullBillData = bill;
    const billId = bill._id || bill.id;
    if (billId) {
      try {
        const [billDoc, items, payments] = await Promise.all([
          Bill.findById(billId).lean(),
          InvoiceItem.find({ billId }).lean(),
          Payment.find({ billId }).sort({ date: -1 }).lean(),
        ]);
        if (billDoc) {
          fullBillData = {
            ...billDoc,
            billDate: resolveEffectiveBillDate(billDoc.billDate, payments),
            items,
            payments,
          };
        }
      } catch (dbErr) {
        console.warn('Bill lookup fallback for email:', dbErr.message);
      }
    }

    const t = parseFloat(fullBillData.totalAmount) || 0;
    const p = parseFloat(fullBillData.advancePaid) || 0;
    const parsedDue = parseFloat(fullBillData.dueAmount);
    const due = Number.isFinite(parsedDue) ? parsedDue : Math.max(0, t - p);
    const status = fullBillData.paymentStatus || (p === 0 ? 'PENDING' : (p >= t && t > 0 ? 'PAID' : 'PARTIALLY PAID'));

    const statusColor = status === 'PAID' ? '#10b981' : (status === 'PENDING' ? '#64748b' : '#f97316');
    const billItems = fullBillData.items && fullBillData.items.length > 0
      ? fullBillData.items
      : [{ description: fullBillData.packageName || 'Tour Package', quantity: fullBillData.travellers || 1, rate: t, amount: t }];

    const htmlBody = `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,sans-serif;">
  <div style="max-width:600px;margin:30px auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08);">
    
    <!-- Header -->
    <div style="background:#1e1b4b;padding:28px 32px;text-align:center;">
      <h1 style="color:#fff;margin:0;font-size:24px;letter-spacing:2px;">BANGALIR BERANO</h1>
      <p style="color:#a5b4fc;margin:6px 0 0;font-size:13px;">Tours and Travels</p>
    </div>

    <!-- Invoice Title -->
    <div style="padding:24px 32px 0;text-align:center;">
      <div style="display:inline-block;border:2px solid #1e1b4b;padding:6px 24px;border-radius:4px;">
        <span style="font-size:14px;font-weight:bold;letter-spacing:3px;color:#1e1b4b;">INVOICE</span>
      </div>
      <p style="color:#64748b;font-size:13px;margin:12px 0 0;">Bill No: <strong style="color:#1e1b4b;">${fullBillData.billNumber}</strong> &nbsp;|&nbsp; Date: <strong>${formatDateDDMMYYYY(resolveEffectiveBillDate(fullBillData.billDate, fullBillData.payments))}</strong></p>
    </div>

    <!-- Customer Info -->
    <div style="padding:20px 32px;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="padding:8px 0;vertical-align:top;width:50%;">
            <p style="margin:0;font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:bold;letter-spacing:1px;">BILLED TO</p>
            <p style="margin:6px 0 2px;font-size:16px;font-weight:bold;color:#0f172a;">${fullBillData.customerName}</p>
            <p style="margin:0;font-size:13px;color:#475569;">${fullBillData.customerPhone || ''}</p>
            ${fullBillData.customerEmail ? `<p style="margin:0;font-size:13px;color:#475569;">${fullBillData.customerEmail}</p>` : ''}
          </td>
          <td style="padding:8px 0;vertical-align:top;text-align:right;">
            <p style="margin:0;font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:bold;letter-spacing:1px;">TOUR PACKAGE</p>
            <p style="margin:6px 0 2px;font-size:14px;font-weight:bold;color:#3730a3;">${fullBillData.packageName || 'N/A'}</p>
            <p style="margin:0;font-size:13px;color:#475569;">Travel: ${formatDisplayDate(fullBillData.travelDate, 'Flexible')}</p>
            <p style="margin:0;font-size:13px;color:#475569;">Pax: ${fullBillData.travellers || 1}</p>
          </td>
        </tr>
      </table>
    </div>

    <!-- Bill Items Table -->
    <div style="padding:0 32px;">
      <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
        <thead>
          <tr style="background:#f8fafc;">
            <th style="padding:10px 14px;text-align:left;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:1px;border-bottom:1px solid #e2e8f0;">Description</th>
            <th style="padding:10px 14px;text-align:center;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:1px;border-bottom:1px solid #e2e8f0;width:60px;">Head</th>
            <th style="padding:10px 14px;text-align:right;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:1px;border-bottom:1px solid #e2e8f0;width:100px;">Rate</th>
            <th style="padding:10px 14px;text-align:right;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:1px;border-bottom:1px solid #e2e8f0;width:100px;">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${billItems.map(item => `
          <tr>
            <td style="padding:10px 14px;font-size:13px;color:#1e293b;border-bottom:1px solid #f1f5f9;font-weight:600;">${item.description}</td>
            <td style="padding:10px 14px;font-size:13px;color:#475569;border-bottom:1px solid #f1f5f9;text-align:center;">${item.quantity}</td>
            <td style="padding:10px 14px;font-size:13px;color:#475569;border-bottom:1px solid #f1f5f9;text-align:right;">₹${(parseFloat(item.rate) || 0).toLocaleString('en-IN')}</td>
            <td style="padding:10px 14px;font-size:13px;color:#1e293b;border-bottom:1px solid #f1f5f9;text-align:right;font-weight:bold;">₹${(parseFloat(item.amount) || 0).toLocaleString('en-IN')}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>

    <!-- Summary -->
    <div style="padding:16px 32px 0;text-align:right;">
      <table style="margin-left:auto;width:260px;border-collapse:collapse;">
        <tr><td style="padding:5px 0;font-size:13px;color:#64748b;">Subtotal:</td><td style="padding:5px 0;font-size:13px;text-align:right;font-weight:600;color:#1e293b;">₹${(parseFloat(fullBillData.subtotal) || t).toLocaleString('en-IN')}</td></tr>
        ${(parseFloat(fullBillData.discount) || 0) > 0 ? `<tr><td style="padding:5px 0;font-size:13px;color:#64748b;">Discount:</td><td style="padding:5px 0;font-size:13px;text-align:right;color:#10b981;">- ₹${(parseFloat(fullBillData.discount) || 0).toLocaleString('en-IN')}</td></tr>` : ''}
        ${(parseFloat(fullBillData.tax) || 0) > 0 ? `<tr><td style="padding:5px 0;font-size:13px;color:#64748b;">Tax:</td><td style="padding:5px 0;font-size:13px;text-align:right;color:#1e293b;">+ ₹${(parseFloat(fullBillData.tax) || 0).toLocaleString('en-IN')}</td></tr>` : ''}
        <tr style="border-top:2px solid #1e1b4b;"><td style="padding:10px 0 5px;font-size:15px;font-weight:bold;color:#1e1b4b;">Total Bill:</td><td style="padding:10px 0 5px;font-size:15px;font-weight:bold;text-align:right;color:#1e1b4b;">₹${t.toLocaleString('en-IN')}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#10b981;font-weight:bold;">Amount Paid:</td><td style="padding:4px 0;font-size:13px;text-align:right;color:#10b981;font-weight:bold;">₹${p.toLocaleString('en-IN')}</td></tr>
        <tr style="background:#fef3c7;"><td style="padding:8px;font-size:14px;font-weight:bold;color:#1e1b4b;">Balance Due:</td><td style="padding:8px;font-size:14px;font-weight:bold;text-align:right;color:#1e1b4b;">₹${due.toLocaleString('en-IN')}</td></tr>
      </table>
    </div>

    <!-- Status Badge -->
    <div style="padding:16px 32px;text-align:right;">
      <span style="display:inline-block;background:${statusColor}20;color:${statusColor};padding:4px 16px;border-radius:99px;font-size:12px;font-weight:bold;letter-spacing:1px;">${status}</span>
    </div>

    <!-- PDF note -->
    <div style="padding:0 32px 20px;text-align:center;">
      <div style="display:inline-block;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:12px 24px;">
        <p style="margin:0;color:#166534;font-size:14px;font-weight:bold;">📎 Invoice PDF attached to this email</p>
        <p style="margin:4px 0 0;color:#15803d;font-size:12px;">Please find your detailed invoice attached as a PDF file.</p>
      </div>
    </div>

    <!-- Footer -->
    <div style="background:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;">
      <p style="margin:0 0 6px;font-size:13px;color:#475569;">For any queries, please contact us:</p>
      <p style="margin:0;font-size:13px;font-weight:bold;color:#1e1b4b;">📞 +91 9830053647 &nbsp;|&nbsp; ✉️ contact@bangalirberano.com</p>
      <p style="margin:10px 0 0;font-size:11px;color:#94a3b8;">42, B G G Sarani, Radha Neel Nibas-II, Bhadrakali, Uttarpara, Hooghly, WB - 712232.<br/>Land Mark : Near Bhadrakali Youth Core Club.</p>
      <p style="margin:8px 0 0;font-size:11px;color:#94a3b8;">Thank you for choosing Bangalir Berano! 🌟</p>
    </div>
  </div>
</body>
</html>`;

    // Generate PDF quickly with PDFKit (~140ms) instead of launching Puppeteer per email
    let pdfBuffer = null;
    try {
      pdfBuffer = await generateWithPDFKit(fullBillData);
    } catch (pdfErr) {
      console.warn('Fast PDFKit generation failed, falling back to generateBillPDF:', pdfErr.message);
      try {
        pdfBuffer = await generateBillPDF(fullBillData);
      } catch (fallbackErr) {
        console.error('All PDF generation methods failed:', fallbackErr);
      }
    }

    const mailOptions = {
      from: `"Bangalir Berano" <${smtpUser}>`,
      to: toEmail,
      subject: `Your Invoice ${fullBillData.billNumber} from Bangalir Berano`,
      html: htmlBody,
    };

    if (pdfBuffer) {
      mailOptions.attachments = [{
        filename: `Invoice_${fullBillData.billNumber}.pdf`,
        content: pdfBuffer,
        contentType: 'application/pdf',
      }];
    }

    await sendMailWithRetry(mailOptions);

    res.json({ success: true, message: 'Email sent successfully!' });
  } catch (err) {
    console.error('Email error:', err);
    res.json({ success: false, error: err.message || 'Failed to send email.' });
  }
};

exports.sendCustomerEmail = async (req, res) => {
  try {
    const { toEmail, subject, messageBody } = req.body;

    if (!toEmail || !messageBody) {
      return res.json({ success: false, error: 'Email and message are required.' });
    }

    const { smtpUser } = getSmtpConfig();
    const transporter = getTransporter();

    if (!transporter) {
      return res.json({ success: false, error: 'Email credentials not configured.' });
    }

    const htmlMessage = messageBody.replace(/\n/g, '<br>');

    const htmlBody = `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,sans-serif;">
  <div style="max-width:600px;margin:30px auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08);">
    
    <!-- Header -->
    <div style="background:#1e1b4b;padding:28px 32px;text-align:center;">
      <h1 style="color:#fff;margin:0;font-size:24px;letter-spacing:2px;">BANGALIR BERANO</h1>
      <p style="color:#a5b4fc;margin:6px 0 0;font-size:13px;">Tours and Travels</p>
    </div>

    <!-- Message Body -->
    <div style="padding:30px 32px; color:#1e293b; font-size:15px; line-height:1.6;">
      ${htmlMessage}
    </div>

    <!-- Footer -->
    <div style="background:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;">
      <p style="margin:0 0 6px;font-size:13px;color:#475569;">For any queries, please contact us:</p>
      <p style="margin:0;font-size:13px;font-weight:bold;color:#1e1b4b;">📞 +91 9830053647 &nbsp;|&nbsp; ✉️ contact@bangalirberano.com</p>
      <p style="margin:10px 0 0;font-size:11px;color:#94a3b8;">42, B G G Sarani, Radha Neel Nibas-II, Bhadrakali, Uttarpara, Hooghly, WB - 712232.<br/>Land Mark : Near Bhadrakali Youth Core Club.</p>
      <p style="margin:8px 0 0;font-size:11px;color:#94a3b8;">Thank you for choosing Bangalir Berano! 🌟</p>
    </div>
  </div>
</body>
</html>`;

    const mailOptions = {
      from: `"Bangalir Berano" <${smtpUser}>`,
      to: toEmail,
      subject: subject || 'Message from Bangalir Berano',
      html: htmlBody,
    };

    await sendMailWithRetry(mailOptions);

    res.json({ success: true, message: 'Email sent successfully!' });
  } catch (err) {
    console.error('Customer email error:', err);
    res.json({ success: false, error: err.message || 'Failed to send email.' });
  }
};

// Send Ticket Bill via Email (completely separate from tour bills)
exports.sendTicketBillEmail = async (req, res) => {
  try {
    const { toEmail, bill } = req.body;

    if (!toEmail || !bill) {
      return res.json({ success: false, error: 'Email and ticket bill data are required.' });
    }

    const { smtpUser } = getSmtpConfig();
    const transporter = getTransporter();

    if (!transporter) {
      return res.json({ success: false, error: 'Email credentials not configured. Please add SMTP_USER and SMTP_PASS to your .env file.' });
    }

    let fullTicketData = bill;
    const billId = bill._id || bill.id;
    if (billId) {
      try {
        const doc = await TicketBill.findById(billId).lean();
        if (doc) {
          fullTicketData = {
            ...doc,
            billDate: resolveEffectiveBillDate(doc.billDate, doc.payments),
          };
        }
      } catch (dbErr) {
        console.warn('Ticket bill lookup fallback for email:', dbErr.message);
      }
    }

    const t = parseFloat(fullTicketData.totalAmount) || 0;
    const p = parseFloat(fullTicketData.advancePaid) || 0;
    const parsedDue = parseFloat(fullTicketData.dueAmount);
    const due = Number.isFinite(parsedDue) ? parsedDue : Math.max(0, t - p);
    const status = fullTicketData.paymentStatus || (p === 0 ? 'PENDING' : (p >= t && t > 0 ? 'PAID' : 'PARTIALLY PAID'));
    const statusColor = status === 'PAID' ? '#10b981' : (status === 'PENDING' ? '#64748b' : '#f97316');

    const routeStr = [fullTicketData.fromLocation, fullTicketData.toLocation].filter(Boolean).join(' → ') || 'N/A';
    const paxStr = formatTicketPassengers(fullTicketData);
    const billItems = fullTicketData.items && fullTicketData.items.length > 0
      ? fullTicketData.items
      : [{ description: `${fullTicketData.ticketType || 'Ticket'} Booking`, quantity: (parseInt(fullTicketData.adultsCount, 10) || 0) + (parseInt(fullTicketData.childrenCount, 10) || 0) || 1, rate: t, amount: t }];

    const htmlBody = `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,sans-serif;">
  <div style="max-width:600px;margin:30px auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08);">
    <div style="background:#1e1b4b;padding:28px 32px;text-align:center;">
      <h1 style="color:#fff;margin:0;font-size:24px;letter-spacing:2px;">BANGALIR BERANO</h1>
      <p style="color:#a5b4fc;margin:6px 0 0;font-size:13px;">Tours and Travels</p>
    </div>

    <div style="padding:24px 32px 0;text-align:center;">
      <div style="display:inline-block;border:2px solid #1e1b4b;padding:6px 24px;border-radius:4px;">
        <span style="font-size:14px;font-weight:bold;letter-spacing:3px;color:#1e1b4b;">TICKET INVOICE</span>
      </div>
      <p style="color:#64748b;font-size:13px;margin:12px 0 0;">Bill No: <strong style="color:#1e1b4b;">${fullTicketData.billNumber}</strong> &nbsp;|&nbsp; Date: <strong>${formatDateDDMMYYYY(resolveEffectiveBillDate(fullTicketData.billDate, fullTicketData.payments))}</strong></p>
    </div>

    <div style="padding:20px 32px;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="padding:8px 0;vertical-align:top;width:50%;">
            <p style="margin:0;font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:bold;letter-spacing:1px;">BILLED TO</p>
            <p style="margin:6px 0 2px;font-size:16px;font-weight:bold;color:#0f172a;">${fullTicketData.customerName}</p>
            <p style="margin:0;font-size:13px;color:#475569;">${fullTicketData.customerPhone || ''}</p>
            ${fullTicketData.customerEmail ? `<p style="margin:0;font-size:13px;color:#475569;">${fullTicketData.customerEmail}</p>` : ''}
          </td>
          <td style="padding:8px 0;vertical-align:top;text-align:right;">
            <p style="margin:0;font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:bold;letter-spacing:1px;">TICKET DETAILS (${fullTicketData.ticketType || 'Train'})</p>
            <p style="margin:6px 0 2px;font-size:14px;font-weight:bold;color:#3730a3;">${routeStr}</p>
            <p style="margin:0;font-size:13px;color:#475569;">Travel: ${formatDisplayDate(fullTicketData.travelDate, 'Flexible')}</p>
            <p style="margin:0;font-size:13px;color:#475569;">Passengers: ${paxStr}</p>
            ${fullTicketData.pnrNumber ? `<p style="margin:2px 0 0;font-size:12px;color:#475569;">PNR: <strong>${fullTicketData.pnrNumber}</strong></p>` : ''}
          </td>
        </tr>
      </table>
    </div>

    <div style="padding:0 32px;">
      <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
        <thead>
          <tr style="background:#f8fafc;">
            <th style="padding:10px 14px;text-align:left;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:1px;border-bottom:1px solid #e2e8f0;">Description</th>
            <th style="padding:10px 14px;text-align:center;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:1px;border-bottom:1px solid #e2e8f0;width:70px;">Passengers</th>
            <th style="padding:10px 14px;text-align:right;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:1px;border-bottom:1px solid #e2e8f0;width:100px;">Rate</th>
            <th style="padding:10px 14px;text-align:right;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:1px;border-bottom:1px solid #e2e8f0;width:100px;">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${billItems.map(item => `
          <tr>
            <td style="padding:10px 14px;font-size:13px;color:#1e293b;border-bottom:1px solid #f1f5f9;font-weight:600;">${item.description}</td>
            <td style="padding:10px 14px;font-size:13px;color:#475569;border-bottom:1px solid #f1f5f9;text-align:center;">${item.quantity}</td>
            <td style="padding:10px 14px;font-size:13px;color:#475569;border-bottom:1px solid #f1f5f9;text-align:right;">₹${(parseFloat(item.rate) || 0).toLocaleString('en-IN')}</td>
            <td style="padding:10px 14px;font-size:13px;color:#1e293b;border-bottom:1px solid #f1f5f9;text-align:right;font-weight:bold;">₹${(parseFloat(item.amount) || 0).toLocaleString('en-IN')}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>

    <div style="padding:16px 32px 0;text-align:right;">
      <table style="margin-left:auto;width:260px;border-collapse:collapse;">
        <tr><td style="padding:5px 0;font-size:13px;color:#64748b;">Subtotal:</td><td style="padding:5px 0;font-size:13px;text-align:right;font-weight:600;color:#1e293b;">₹${(parseFloat(fullTicketData.subtotal) || t).toLocaleString('en-IN')}</td></tr>
        ${(parseFloat(fullTicketData.discount) || 0) > 0 ? `<tr><td style="padding:5px 0;font-size:13px;color:#64748b;">Discount:</td><td style="padding:5px 0;font-size:13px;text-align:right;color:#10b981;">- ₹${(parseFloat(fullTicketData.discount) || 0).toLocaleString('en-IN')}</td></tr>` : ''}
        ${(parseFloat(fullTicketData.tax) || 0) > 0 ? `<tr><td style="padding:5px 0;font-size:13px;color:#64748b;">Tax:</td><td style="padding:5px 0;font-size:13px;text-align:right;color:#1e293b;">+ ₹${(parseFloat(fullTicketData.tax) || 0).toLocaleString('en-IN')}</td></tr>` : ''}
        <tr style="border-top:2px solid #1e1b4b;"><td style="padding:10px 0 5px;font-size:15px;font-weight:bold;color:#1e1b4b;">Total Bill:</td><td style="padding:10px 0 5px;font-size:15px;font-weight:bold;text-align:right;color:#1e1b4b;">₹${t.toLocaleString('en-IN')}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#10b981;font-weight:bold;">Amount Paid:</td><td style="padding:4px 0;font-size:13px;text-align:right;color:#10b981;font-weight:bold;">₹${p.toLocaleString('en-IN')}</td></tr>
        <tr style="background:#fef3c7;"><td style="padding:8px;font-size:14px;font-weight:bold;color:#1e1b4b;">Balance Due:</td><td style="padding:8px;font-size:14px;font-weight:bold;text-align:right;color:#1e1b4b;">₹${due.toLocaleString('en-IN')}</td></tr>
      </table>
    </div>

    <div style="padding:16px 32px;text-align:right;">
      <span style="display:inline-block;background:${statusColor}20;color:${statusColor};padding:4px 16px;border-radius:99px;font-size:12px;font-weight:bold;letter-spacing:1px;">${status}</span>
    </div>

    <div style="padding:0 32px 20px;text-align:center;">
      <div style="display:inline-block;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:12px 24px;">
        <p style="margin:0;color:#166534;font-size:14px;font-weight:bold;">📎 Ticket Invoice PDF attached to this email</p>
        <p style="margin:4px 0 0;color:#15803d;font-size:12px;">Please find your detailed ticket invoice attached as a PDF file.</p>
      </div>
    </div>

    <div style="background:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;">
      <p style="margin:0 0 6px;font-size:13px;color:#475569;">For any queries, please contact us:</p>
      <p style="margin:0;font-size:13px;font-weight:bold;color:#1e1b4b;">📞 +91 9830033647 &nbsp;|&nbsp; ✉️ contact@bangalirberano.com</p>
      <p style="margin:10px 0 0;font-size:11px;color:#94a3b8;">42, B G G Sarani, Radha Neel Nibas-II, Bhadrakali, Uttarpara, Hooghly, WB - 712232.<br/>Land Mark : Near Bhadrakali Youth Core Club.</p>
      <p style="margin:8px 0 0;font-size:11px;color:#94a3b8;">Thank you for choosing Bangalir Berano! 🌟</p>
    </div>
  </div>
</body>
</html>`;

    let pdfBuffer = null;
    try {
      pdfBuffer = await generateTicketWithPDFKit(fullTicketData);
    } catch (pdfErr) {
      console.warn('Fast ticket PDFKit failed, falling back:', pdfErr.message);
      try {
        pdfBuffer = await generateTicketBillPDF(fullTicketData);
      } catch (fallbackErr) {
        console.error('All ticket PDF generation methods failed:', fallbackErr);
      }
    }

    const mailOptions = {
      from: `"Bangalir Berano" <${smtpUser}>`,
      to: toEmail,
      subject: `Your Ticket Invoice ${fullTicketData.billNumber} from Bangalir Berano`,
      html: htmlBody,
    };

    if (pdfBuffer) {
      mailOptions.attachments = [{
        filename: `Ticket_Invoice_${fullTicketData.billNumber}.pdf`,
        content: pdfBuffer,
        contentType: 'application/pdf',
      }];
    }

    await sendMailWithRetry(mailOptions);
    res.json({ success: true, message: 'Email sent successfully!' });
  } catch (err) {
    console.error('Ticket email error:', err);
    res.json({ success: false, error: err.message || 'Failed to send email.' });
  }
};
