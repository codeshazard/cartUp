export function shoppingGroups(room) {
  if (!room.me.host) return new Map((room.groupCart?.lines ?? []).map((line, index) => [index, line]));
  return groupItems(room.items);
}

export function groupItems(items) {
  const groups = new Map();
  for (const item of items) {
    if (item.status !== 'Agreed') continue;
    const key = item.link && !item.hasImage && !item.image ? JSON.stringify([item.link, item.name.trim().toLowerCase()]) : item.id;
    const group = groups.get(key) || { item, quantity: 0, paise: 0 };
    group.quantity += item.quantity;
    // Quotes are totals for the entire line, including its quantity.
    group.paise += item.paise;
    groups.set(key, group);
  }
  return groups;
}

export function orderProgress(room) {
  const host = room.me.host;
  if (room.stage === 'expired') return 'Room closed · refunds simulated';
  if (room.payments.some(payment => payment.report && payment.report.status !== 'resolved'))
    return room.closed ? 'Room closed · report in progress' : 'Order placed · report in progress';
  if (room.closed) return 'Room closed · all transactions settled';
  if (room.stage === 'placed') {
    const held = room.payments.filter(payment => payment.status === 'Held');
    if (held.length && held.every(p=>p.handoffAt))
      return held.some(p=>p.protectedAmount) ? 'Collected · payment protected' : 'Collected · dispute in progress';
    if (room.delivery && held.length) {
      if (room.delivery.readyAt != null) return 'Ready for pickup';
      return room.delivery.dispatchedAt ? 'Out for delivery' : 'Order placed · awaiting delivery';
    }
    if (!host) return held.length ? 'Order placed · awaiting pickup' : 'Your payment is settled';
    return 'Order placed · ' + (room.payments.length - held.length) + ' of ' + room.payments.length + ' settled';
  }
  if (room.stage === 'locked') return host ? 'Room locked · post order proof' : 'Room locked · waiting for host proof';
  if (!host && room.payments.length) return 'Payment held · waiting for the host to lock the cart';
  if (!room.items.length) return host ? 'Cart open · waiting for requests' : 'Cart open · add your items';
  if (!host) {
    if (room.checkoutPending) return 'Checkout started · check payment status';
    if (room.items.some(item => item.status === 'Quoted')) return 'Review your quotes';
    if (room.items.some(item => item.status === 'Offered')) return 'Waiting for host approval';
    if (room.items.some(item => item.status === 'Requested')) return 'Waiting for host prices';
    return 'Prices agreed · ready for checkout';
  }
  const { paid, total } = readiness(room);
  return 'Cart open · ' + paid + ' of ' + total + ' buyers paid';
}

export function readiness(room) {
  const buyers = new Set(room.items.map(item => item.buyer));
  const payments = new Set(room.payments.map(payment => payment.buyer));
  const paid = [...buyers].filter(id => payments.has(id)).length;
  return { paid, total: buyers.size, ready: buyers.size > 0 && paid === buyers.size };
}
