const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

// Phase 4 (6 Dec 2026): an owner's pay or bonus that arrived from the LMS (plan 3m and 6). It waits on Home until
// Ayman types the rate he got (then it becomes an income, split as usual) or ignores it with a reason. The same LMS
// id is kept once, so a retry from the LMS never makes a second one. Undoing its income brings it back to waiting.
const IncomingPay = mongoose.model(
  'IncomingPay',
  new mongoose.Schema(
    {
      lmsId: { type: String, required: true, unique: true },
      kind: { type: String, enum: ['owner_pay', 'bonus'], required: true },
      cents: { type: Number, required: true }, // US dollars, in cents
      currency: { type: String, enum: ['USD'], default: 'USD' },
      day: { type: String, required: true }, // 'YYYY-MM-DD', the day the LMS paid it
      month: { type: String, required: true }, // the LMS month it is for, 'YYYY-MM'
      status: { type: String, enum: ['waiting', 'split', 'ignored'], default: 'waiting' },
      round: { type: Number, default: 1 }, // goes up each time its income is undone (a new income can then be saved)
      txn: { type: ObjectId, ref: 'Txn', default: null }, // the income it became
      ignoredReason: { type: String, default: '', maxlength: 200 },
      doneAt: { type: Date, default: null }
    },
    { timestamps: true }
  ),
  'incoming_pay'
);

module.exports = IncomingPay;
