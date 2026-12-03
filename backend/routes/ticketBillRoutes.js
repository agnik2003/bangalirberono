const express = require('express');
const router = express.Router();
const ticketBillController = require('../controllers/ticketBillController');

router.post('/', ticketBillController.createTicketBill);
router.get('/', ticketBillController.getTicketBills);
router.get('/:id', ticketBillController.getTicketBillById);
router.put('/:id', ticketBillController.updateTicketBill);
router.delete('/:id', ticketBillController.deleteTicketBill);
router.get('/:id/pdf', ticketBillController.downloadTicketBillPDF);

router.post('/:id/payments', ticketBillController.addTicketPayment);
router.put('/:id/payments/:paymentId', ticketBillController.updateTicketPayment);
router.delete('/:id/payments/:paymentId', ticketBillController.deleteTicketPayment);

module.exports = router;
