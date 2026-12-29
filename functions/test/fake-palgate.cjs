/** Test only: answers for api1.pal-es.com, so no test can reach a real gate. */
const real = globalThis.fetch;
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
globalThis.__palgate = { calls: [], fail: false };
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith('https://api1.pal-es.com/')) return real(input, init);
  const token = init?.headers?.['X-Bt-Token'] ?? null;
  globalThis.__palgate.calls.push({ url, token });
  if (globalThis.__palgate.fail) return reply({ status: 'failed', err: true, msg: 'Gate is offline' });
  if (url.includes('/un/secondary/init/')) {
    await new Promise((r) => setTimeout(r, Number(process.env.FAKE_LINK_MS ?? 20)));
    return reply({ status: 'ok', err: null, user: { id: '972500009999', token: 'cd'.repeat(16) }, secondary: '2' });
  }
  if (url.includes('/devices')) {
    return reply({
      status: 'ok', err: null,
      devices: [{ id: 'WEB1', name1: 'Beach house' }, { id: 'DUO', name1: 'In', name2: 'Out', output1: true, output2: true }],
    });
  }
  return reply({ status: 'ok', err: null, msg: 'ok' });
};
