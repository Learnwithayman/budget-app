const mongoose = require('mongoose');

// An envelope (plan 5.3): how it is filled (a fixed amount a month, or a percentage of what is left after the bills
// and the fixed amounts) and how its spending works (P3-1: "goes out in one go" or "I type what I spend").
// Its balance is not stored: it is what the ledger's lines add up to.
const envelopeSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true }, // stable: 'shield' and 'projects' pay projects (5.3)
    name: { type: String, required: true, trim: true, maxlength: 40 },
    colour: { type: String, default: '#8A9690' },
    order: { type: Number, default: 0 }, // also the order the fixed amounts are filled in (5.4)
    active: { type: Boolean, default: true },
    fill: { type: String, enum: ['fixed', 'percent'], default: 'percent' },
    fixedPiasters: { type: Number, default: 0 },
    percentBp: { type: Number, default: 0 }, // 2% = 200; the percentage envelopes total 10,000
    spending: { type: String, enum: ['one_go', 'typed'], default: 'typed' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Envelope', envelopeSchema, 'envelopes');
