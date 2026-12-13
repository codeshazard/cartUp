import { createHmac, timingSafeEqual } from 'node:crypto';

export function createRazorpayTest(key, secret, fetcher = fetch) {
  if (!key && !secret) return null;
  if (!/^rzp_test_[A-Za-z0-9]+$/.test(key || '') || !secret) {
    throw new Error('Set a Razorpay Test Mode key ID and secret together. This build accepts test keys only.');
  }
  async function request(path, body) {
    const response = await fetcher('https://api.razorpay.com/v1' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64'), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(12000)
    }).catch(() => null);
    if (!response?.ok) throw Object.assign(new Error('Razorpay test mode is unavailable. Please retry.'), { status: 502 });
    return response.json();
  }
  return {
    key,
    async order(amount, receipt) {
      const order = await request('/orders', { amount, currency: 'INR', receipt, partial_payment: false });
      if (!/^order_[A-Za-z0-9]+$/.test(order.id) || order.amount !== amount || order.currency !== 'INR') {
        throw Object.assign(new Error('Razorpay returned an unexpected test order.'), { status: 502 });
      }
      return order.id;
    },
    async captured(orderId, amount, callback) {
      if (callback) {
        const { razorpay_order_id: returnedOrder, razorpay_payment_id: paymentId, razorpay_signature: signature } = callback;
        const expected = createHmac('sha256', secret).update(orderId + '|' + paymentId).digest();
        if (returnedOrder !== orderId || !/^pay_[A-Za-z0-9]+$/.test(paymentId || '') ||
          !/^[a-f0-9]{64}$/i.test(signature || '') || !timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
          throw Object.assign(new Error('Razorpay could not verify this checkout response.'), { status: 400 });
        }
      }
      const { items } = await request('/orders/' + orderId + '/payments');
      return items.find(payment => payment.order_id === orderId && payment.amount === amount &&
        payment.currency === 'INR' && payment.status === 'captured' && /^pay_[A-Za-z0-9]+$/.test(payment.id) &&
        (!callback || payment.id === callback.razorpay_payment_id))?.id;
    }
  };
}
