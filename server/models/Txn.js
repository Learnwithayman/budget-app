const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

// The ledger (plan 5.3), append-only: every change of money is one Txn and nothing is ever edited or deleted.
// A mistake gets a reversal that points to the original. Each line moves one envelope or one bill up or down.
// Every Txn balances: the income steps add up to the income, a payment's lines add up to minus its amount,
// a move adds up to 0.
const lineSchema = new mongoose.Schema(
  {
    envelope: { type: ObjectId, ref: 'Envelope', default: null },
    bill: { type: ObjectId, ref: 'Bill', default: null },
    dueMonth: { type: String, default: null }, // a bill line: the payment it is for
    // bill / fixed / percent / one_go (income), spend, move, pay, project, start
    step: { type: String, required: true },
    piasters: { type: Number, required: true }
  },
  { _id: false }
);

const TYPES = ['opening', 'income', 'expense', 'transfer', 'bill_payment', 'project_payment', 'reversal'];

const txnSchema = new mongoose.Schema(
  {
    type: { type: String, enum: TYPES, required: true },
    day: { type: String, required: true }, // 'YYYY-MM-DD', Cairo
    month: { type: String, required: true, index: true }, // a reversal keeps the month of what it undoes
    description: { type: String, default: '', maxlength: 120 },
    source: { type: String, enum: ['manual', 'setup', 'lms', 'quick'], default: 'manual' },
    currency: { type: String, enum: ['EGP', 'USD'], default: 'EGP' },
    originalAmount: { type: Number, default: null }, // cents for USD, piasters for EGP
    rateScaled: { type: Number, default: null }, // EGP for 1 USD × 10,000 (saved with the income forever, 5.2)
    amountPiasters: { type: Number, required: true },
    lines: { type: [lineSchema], default: [] },
    bill: { type: ObjectId, ref: 'Bill', default: null },
    dueMonth: { type: String, default: null },
    project: { type: ObjectId, ref: 'Project', default: null },
    reverses: { type: ObjectId, ref: 'Txn', default: null },
    reversedBy: { type: ObjectId, ref: 'Txn', default: null },
    reversedAt: { type: Date, default: null },
    reason: { type: String, default: '', maxlength: 200 },
    requestId: { type: String } // one form sent twice saves once
  },
  { timestamps: true }
);

txnSchema.index({ requestId: 1 }, { unique: true, sparse: true });
txnSchema.index({ day: -1, createdAt: -1 });
txnSchema.index({ type: 1, bill: 1 });

txnSchema.pre('validate', function checkLines(next) {
  for (const l of this.lines) {
    if (!!l.envelope === !!l.bill) return next(new Error('Each line moves exactly one envelope or one bill'));
    if (!Number.isSafeInteger(l.piasters) || l.piasters === 0) return next(new Error('Each line moves a whole, non-zero amount'));
  }
  if (!Number.isSafeInteger(this.amountPiasters) || this.amountPiasters < 0) return next(new Error('Bad amount'));
  return next();
});

txnSchema.statics.TYPES = TYPES;

module.exports = mongoose.model('Txn', txnSchema, 'txns');
