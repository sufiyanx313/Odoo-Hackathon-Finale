const bcrypt = require('bcrypt');

function validPassword(password) {
  return typeof password === 'string' && password.length > 0 && Buffer.byteLength(password, 'utf8') <= 72;
}

function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

module.exports = { validPassword, hashPassword };
