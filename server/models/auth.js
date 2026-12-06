const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

// Login (Q8, Q8b): one account (Ayman). A password, then a 6-digit code, then the device stays logged in until
// Log out. Only scrambled copies of the password, codes and session keys are kept.

const User = mongoose.model(
  'User',
  new mongoose.Schema(
    {
      email: { type: String, required: true, unique: true, lowercase: true, trim: true },
      passwordHash: { type: String, required: true },
      failedTries: { type: Number, default: 0 },
      lockedUntil: { type: Date, default: null },
      lastLoginAt: { type: Date, default: null }
    },
    { timestamps: true }
  ),
  'users'
);

// A logged-in device. The cookie holds a random key; only its SHA-256 is kept.
const Session = mongoose.model(
  'Session',
  new mongoose.Schema(
    {
      tokenHash: { type: String, required: true, unique: true },
      user: { type: ObjectId, ref: 'User', required: true },
      device: { type: String, default: '' },
      lastSeenAt: { type: Date, default: Date.now },
      revokedAt: { type: Date, default: null }
    },
    { timestamps: true }
  ),
  'sessions'
);

// The 6-digit code of one login: lasts 5 minutes, works once, 5 tries (Q8)
const LoginCode = mongoose.model(
  'LoginCode',
  new mongoose.Schema(
    {
      user: { type: ObjectId, ref: 'User', required: true },
      pendingHash: { type: String, required: true, unique: true }, // ties the code to the password step
      codeHash: { type: String, required: true },
      expiresAt: { type: Date, required: true },
      tries: { type: Number, default: 0 },
      usedAt: { type: Date, default: null }
    },
    { timestamps: true }
  ),
  'login_codes'
);

// Backup codes (Q8): for when the code cannot be delivered. Each works once.
const BackupCode = mongoose.model(
  'BackupCode',
  new mongoose.Schema(
    {
      user: { type: ObjectId, ref: 'User', required: true },
      codeHash: { type: String, required: true, unique: true },
      usedAt: { type: Date, default: null }
    },
    { timestamps: true }
  ),
  'backup_codes'
);

// Phase 4 (6 Dec 2026): the first-time "Set your password" (plan 3m). The new password (only its scrambled copy)
// waits here until the WhatsApp code confirms it; removed once the account is made.
const SetupCode = mongoose.model(
  'SetupCode',
  new mongoose.Schema(
    {
      email: { type: String, required: true },
      passwordHash: { type: String, required: true },
      pendingHash: { type: String, required: true, unique: true },
      codeHash: { type: String, required: true },
      expiresAt: { type: Date, required: true },
      tries: { type: Number, default: 0 },
      usedAt: { type: Date, default: null }
    },
    { timestamps: true }
  ),
  'setup_codes'
);

module.exports = { User, Session, LoginCode, BackupCode, SetupCode };
