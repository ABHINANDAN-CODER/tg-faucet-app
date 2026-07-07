// FaucetPay API client - https://faucetpay.io/page/api-documentation
const { getSetting } = require('../config/settings');
const { toSatoshi } = require('../utils/helpers');

const BASE = 'https://faucetpay.io/api/v1';

async function fpPost(endpoint, params) {
  const apiKey = await getSetting('faucetpay_api_key');
  if (!apiKey) return { status: 0, message: 'FaucetPay API key not configured' };
  const body = new URLSearchParams({ api_key: apiKey, ...params });
  const res = await fetch(`${BASE}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  return res.json();
}

// amount is in coin units (e.g. 0.00000200 LTC)
async function send(toEmail, amount, currency, ip = '') {
  return fpPost('send', {
    amount: String(toSatoshi(amount)),
    to: toEmail,
    currency: currency.toUpperCase(),
    ip_address: ip || ''
  });
}

async function getBalance(currency) {
  return fpPost('balance', { currency: currency.toUpperCase() });
}

// Verifies an address/email belongs to a FaucetPay user
async function checkAddress(address, currency) {
  return fpPost('checkaddress', { address, currency: currency.toUpperCase() });
}

async function currencies() {
  return fpPost('currencies', {});
}

module.exports = { send, getBalance, checkAddress, currencies };
