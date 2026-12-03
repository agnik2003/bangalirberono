const mongoose = require('mongoose');

const ticketItemSchema = new mongoose.Schema({
  description: { type: String, required: true },
  quantity: { type: Number, default: 1 },
  rate: { type: Number, default: 0 },
  amount: { type: Number, default: 0 },
}, { _id: false });

const ticketPaymentSchema = new mongoose.Schema({
  amount: { type: Number, required: true },
  method: { type: String, default: 'Cash' },
  date: { type: Date, default: Date.now },
  transactionId: String,
  upiId: String,
  paymentApp: String,
  bankName: String,
  accountNumber: String,
  transferType: String,
  cardType: String,
  cardNetwork: String,
  cardLast4: String,
  notes: String,
});

const ticketBillSchema = new mongoose.Schema({
  customerName: { type: String, required: true },
  customerPhone: { type: String, required: true },
  customerEmail: { type: String, default: '' },
  customerAddress: { type: String, default: '' },

  ticketType: { type: String, enum: ['Flight', 'Train', 'Bus'], default: 'Train' },
  tripMode: { type: String, enum: ['One Way', 'Round Trip'], default: 'One Way' },
  fromLocation: { type: String, default: '' },
  toLocation: { type: String, default: '' },
  travelDate: { type: String, default: '' },
  returnDate: { type: String, default: '' },
  carrierName: { type: String, default: '' },
  travelClass: { type: String, default: '' },
  pnrNumber: { type: String, default: '' },

  pricingMode: { type: String, enum: ['total', 'per_head'], default: 'total' },
  baseTicketCost: { type: Number, default: 0 },
  adultsCount: { type: Number, default: 1 },
  adultFare: { type: Number, default: 0 },
  childrenCount: { type: Number, default: 0 },
  childFare: { type: Number, default: 0 },
  infantsCount: { type: Number, default: 0 },
  infantFare: { type: Number, default: 0 },
  serviceCharge: { type: Number, default: 0 },

  items: { type: [ticketItemSchema], default: [] },
  notes: { type: String, default: '' },

  subtotal: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  tax: { type: Number, default: 0 },
  totalAmount: { type: Number, required: true },
  advancePaid: { type: Number, default: 0 },
  dueAmount: { type: Number, default: 0 },
  paymentStatus: { type: String, default: 'PENDING' },

  payments: { type: [ticketPaymentSchema], default: [] },

  billDate: { type: Date, default: Date.now },
  billNumber: { type: String, required: true, unique: true },
}, { timestamps: true });

module.exports = mongoose.model('TicketBill', ticketBillSchema);
