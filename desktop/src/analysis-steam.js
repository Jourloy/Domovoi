// Resolve only Steam store links. Never send a request to an agent-supplied host.
async function steamGames(competitors, visit) {
  const games = new Map();
  for (const item of competitors.slice(0, 20)) {
    const id = /^https?:\/\/store\.steampowered\.com\/app\/(\d{1,10})(?:[/?#]|$)/i.exec(item.url)?.[1];
    if (id) games.set(id, item);
  }
  const entries = [...games];
  for (let i = 0; i < entries.length; i += 4) {
    await Promise.all(entries.slice(i, i + 4).map(([id, item]) => visit(id, item, games.size)));
  }
}

async function request(url) {
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (res.ok) return (await res.json()).response;
  } catch {
    // A blocked or rate-limited service is a gap in the sample, never zero players.
  }
}

async function online(competitors) {
  await steamGames(competitors, async (id, item) => {
    const url = 'https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=' + id;
    const stats = await request(url);
    item.activity = stats?.result === 1 && Number.isSafeInteger(stats.player_count) && stats.player_count >= 0
      ? { value: stats.player_count, metric: 'Players online', period: new Date().toISOString(), url } : null;
  });
}

async function reviews(competitors) {
  const sample = [];
  await steamGames(competitors, async (id, item, count) => {
    const params = { appid: Number(id), languages: ['all'], purchase_type: 1, num_per_page: Math.min(8, Math.floor(36 / count)) };
    const data = await request('https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?input_json=' + encodeURIComponent(JSON.stringify(params)));
    if (!Array.isArray(data?.reviews)) return;
    for (const row of data.reviews.slice(0, params.num_per_page)) {
      if (!/^\d{17}$/.test(row.author?.steamid) || typeof row.review !== 'string' || !row.review.trim()) continue;
      sample.push({ product: item.name, excerpt: row.review.slice(0, 400), created: row.timestamp_created,
        url: 'https://steamcommunity.com/profiles/' + row.author.steamid + '/recommended/' + id + '/' });
    }
  });
  return sample;
}

module.exports = { online, reviews };
