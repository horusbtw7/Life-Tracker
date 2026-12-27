const Subscriptions = (() => {
  const day = 86400000;

  function expires(item) {
    const date = new Date(item.start + 'T00:00:00Z');
    if (item.unit === 'day' || item.unit === 'week') {
      date.setUTCDate(date.getUTCDate() + item.duration * (item.unit === 'week' ? 7 : 1));
    } else {
      const original = date.getUTCDate();
      date.setUTCDate(1);
      date.setUTCMonth(date.getUTCMonth() + item.duration * (item.unit === 'year' ? 12 : 1));
      const last = new Date(date);
      last.setUTCMonth(last.getUTCMonth() + 1, 0);
      date.setUTCDate(Math.min(original, last.getUTCDate()));
    }
    return date.toISOString().split('T')[0];
  }

  function dateKey(date) {
    return [String(date.getFullYear()).padStart(4,'0'), ...[date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0'))].join('-');
  }

  function durationText(ms) {
    const hours = Math.floor(ms / 3600000);
    if (!hours) return 'less than 1 hour';
    const days = Math.floor(hours / 24), rest = hours % 24;
    return [days && days + (days === 1 ? ' day' : ' days'), rest && rest + (rest === 1 ? ' hour' : ' hours')].filter(Boolean).join(' ');
  }

  function countdown(item, now = new Date()) {
    if (typeof now === 'string') now = new Date(now.length === 10 ? now + 'T00:00' : now);
    if (item.startTime) {
      const start = new Date(item.start + 'T' + item.startTime).getTime();
      const end = new Date(expires(item) + 'T' + item.startTime).getTime();
      if (now < start) return 'Starts in ' + durationText(start - now);
      if (+now === end) return 'Expired now';
      if (now > end) return 'Expired ' + durationText(now - end) + ' ago';
      const remaining = durationText(end - now);
      return remaining[0].toUpperCase() + remaining.slice(1) + ' left';
    }
    const today = dateKey(now);
    const diff = date => Math.round((Date.parse(date) - Date.parse(today)) / day);
    const untilStart = diff(item.start), left = diff(expires(item));
    const days = n => n + (n === 1 ? ' day' : ' days');
    if (untilStart > 0) return 'Starts in ' + days(untilStart);
    if (left === 0) return 'Expired today';
    if (left < 0) return 'Expired ' + days(-left) + ' ago';
    return days(left) + ' left';
  }
  return {expires, countdown};
})();
if (typeof module !== 'undefined') module.exports = Subscriptions;
