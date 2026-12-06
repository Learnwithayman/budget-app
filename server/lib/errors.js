const mongoose = require('mongoose');

// An answer to send back: the status and a plain-English message (plus extra fields for the screen)
class HttpError extends Error {
  constructor(status, message, extra = undefined) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const need = (condition, message, status = 400, extra = undefined) => {
  if (!condition) throw new HttpError(status, message, extra);
};

// A database id from the screen, or a 404 with "Unknown <what>."
const idOf = (value, what) => {
  need(typeof value === 'string' && mongoose.isValidObjectId(value), `Unknown ${what}.`, 404);
  return value;
};

module.exports = { HttpError, need, idOf };
