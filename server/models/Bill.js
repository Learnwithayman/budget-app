const mongoose = require('mongoose');

// A bill or installment (a commitment, plan 5.4b). Its payment months come from firstDueMonth, every N months, until
// `count` payments or `endMonth` (or no end). Amount changes keep their history ("from March the installment is
// 12,000"), so old months keep the old amount. What is set aside for it is not stored: it is what the ledger's lines
// on this bill add up to (P3-2: a bit every month).
const billSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    everyMonths: { type: Number, required: true, min: 1, max: 24 },
    firstDueMonth: { type: String, required: true }, // 'YYYY-MM': the first payment the app sees
    count: { type: Number, default: null }, // payments from firstDueMonth on; null = no end, or see endMonth
    endMonth: { type: String, default: null },
    amounts: [{ _id: false, fromMonth: { type: String, required: true }, piasters: { type: Number, required: true } }],
    paidBefore: { type: Number, default: 0 }, // payments made before the app (starting point): "12 of 36 paid"
    trackFrom: { type: String, required: true }, // the month it was added: setting aside never starts before it
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', default: null }, // each payment moves the project
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true } // false = stopped by hand (kept, with its history)
  },
  { timestamps: true }
);

module.exports = mongoose.model('Bill', billSchema, 'bills');
