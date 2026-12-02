const SYMBOL = "BTCUSDT"; // غيّر الزوج هنا إذا أردت مثل ETHUSDT
const AMPLITUDE = 2;
const DEVIATION = 2;
const ATR_PERIOD = 100;
const INTERVAL = "15m";

const BOT_TOKEN = process.env.BOT_TOKEN;
const CHAT_ID = process.env.CHAT_ID;

function sma(values, length, index) {
  if (index + 1 < length) return NaN;
  let sum = 0;
  for (let i = index - length + 1; i <= index; i++) sum += values[i];
  return sum / length;
}

function highest(values, length, index) {
  let val = -Infinity;
  for (let i = Math.max(0, index - length + 1); i <= index; i++) val = Math.max(val, values[i]);
  return val;
}

function lowest(values, length, index) {
  let val = Infinity;
  for (let i = Math.max(0, index - length + 1); i <= index; i++) val = Math.min(val, values[i]);
  return val;
}

function calculateATR(data, period) {
  const out = Array(data.length).fill(NaN);
  if (data.length < period) return out;
  const tr = data.map((bar, i) => {
    if (i === 0) return bar.h - bar.l;
    const prevClose = data[i - 1].c;
    return Math.max(bar.h - bar.l, Math.abs(bar.h - prevClose), Math.abs(bar.l - prevClose));
  });
  let seed = 0;
  for (let i = 0; i < period; i++) seed += tr[i];
  out[period - 1] = seed / period;
  for (let i = period; i < data.length; i++) {
    out[i] = (out[i - 1] * (period - 1) + tr[i]) / period;
  }
  return out;
}

function calculateHalfTrend(data, amplitude, channelDeviation) {
  const highs = data.map(b => b.h);
  const lows = data.map(b => b.l);
  const closes = data.map(b => b.c);
  const atr = calculateATR(data, ATR_PERIOD);

  const out = [];
  const upHist = [];
  const downHist = [];

  let trend = 0;
  let nextTrend = 0;
  let maxLow = data[0].l;
  let minHigh = data[0].h;
  let up = 0;
  let down = 0;

  for (let i = 0; i < data.length; i++) {
    const highPrice = highest(highs, amplitude, i);
    const lowPrice = lowest(lows, amplitude, i);
    const highMA = sma(highs, amplitude, i);
    const lowMA = sma(lows, amplitude, i);
    const prevLow = i > 0 ? lows[i - 1] : lows[i];
    const prevHigh = i > 0 ? highs[i - 1] : highs[i];

    if (nextTrend === 1) {
      maxLow = Math.max(lowPrice, maxLow);
      if (highMA < maxLow && closes[i] < prevLow) {
        trend = 1;
        nextTrend = 0;
        minHigh = highPrice;
      }
    } else {
      minHigh = Math.min(highPrice, minHigh);
      if (lowMA > minHigh && closes[i] > prevHigh) {
        trend = 0;
        nextTrend = 1;
        maxLow = lowPrice;
      }
    }

    const prevTrend = i > 0 ? out[i - 1].trend : NaN;
    const prevUp = i > 0 ? upHist[i - 1] : NaN;
    const prevDown = i > 0 ? downHist[i - 1] : NaN;

    if (trend === 0) {
      up = (i > 0 && prevTrend !== 0)
        ? (Number.isNaN(prevDown) ? down : prevDown)
        : (Number.isNaN(prevUp) ? maxLow : Math.max(maxLow, prevUp));
    } else {
      down = (i > 0 && prevTrend !== 1)
        ? (Number.isNaN(prevUp) ? up : prevUp)
        : (Number.isNaN(prevDown) ? minHigh : Math.min(minHigh, prevDown));
    }

    upHist.push(up);
    downHist.push(down);
    const center = trend === 0 ? up : down;
    const band = channelDeviation * (atr[i] / 2);

    out.push({ trend, center, upper: center + band, lower: center - band });
  }
  return out;
}

async function run() {
  if (!BOT_TOKEN || !CHAT_ID) {
    throw new Error("BOT_TOKEN أو CHAT_ID غير مضبوطين.");
  }

  const res = await fetch(`https://api.binance.com/api/v3/klines?symbol=${SYMBOL}&interval=${INTERVAL}&limit=500`);
  if (!res.ok) throw new Error(`خطأ من Binance: ${res.status}`);
  const klines = await res.json();

  const closed = klines.slice(0, -1).map(k => ({
    t: Number(k[0]), o: Number(k[1]), h: Number(k[2]),
    l: Number(k[3]), c: Number(k[4]), v: Number(k[5])
  }));

  const calc = calculateHalfTrend(closed, AMPLITUDE, DEVIATION);
  const currentTrend = calc[calc.length - 1].trend; // 0 = شراء، 1 = بيع
  const previousTrend = calc[calc.length - 2].trend;
  const lastBar = closed[closed.length - 1];

  if (currentTrend !== previousTrend) {
    const isBuy = currentTrend === 0;
    const text = isBuy
      ? `🟢 إشارة شراء (BUY)\nالزوج: ${SYMBOL} (${INTERVAL})\nالسعر: ${lastBar.c}\nHalfTrend أصبح أخضر`
      : `🔴 إشارة بيع (SELL)\nالزوج: ${SYMBOL} (${INTERVAL})\nالسعر: ${lastBar.c}\nHalfTrend أصبح أحمر`;

    const tgRes = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: CHAT_ID, text })
    });
    if (!tgRes.ok) throw new Error(`فشل إرسال تيليجرام: ${tgRes.status}`);
    console.log("تم إرسال الإشارة إلى تيليجرام.");
  } else {
    console.log("لا يوجد تغير جديد في الإشارة.");
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
