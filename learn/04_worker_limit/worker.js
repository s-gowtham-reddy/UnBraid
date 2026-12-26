export default {
  async fetch(request) {
    const wanted = Math.min(Number(new URL(request.url).searchParams.get("ms")) || 5, 2000);
    const started = Date.now();
    let rounds = 0;
    let value = 0;
    while (Date.now() - started < wanted && rounds < wanted * 200000) {
      value += Math.sqrt(rounds);
      rounds += 1;
    }
    return Response.json({ asked_ms: wanted, rounds, value: Math.round(value) });
  },
};
