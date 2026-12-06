const mongoose = require('mongoose');

// A project (plan 5.3), for example "Apartment finishing", EGP 500,000. Paid so far = paidBefore (the starting point)
// + its payments in the ledger (from Projects or Shield, or a bill linked to it). There is no loan type at all.
const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    targetPiasters: { type: Number, default: 0 }, // 0 = no target
    paidBefore: { type: Number, default: 0 },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Project', projectSchema, 'projects');
