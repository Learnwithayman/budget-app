const mongoose = require('mongoose');

// One document: the app's own settings
const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main', unique: true },
    setupDone: { type: Boolean, default: false } // the first-time setup was finished
  },
  { timestamps: true }
);

module.exports = mongoose.model('Settings', settingsSchema, 'settings');
