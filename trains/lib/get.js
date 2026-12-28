// Brings the page's own files. A connection that breaks or falls silent gets a few more tries before the file counts as lost.

/** A file's bytes. idle: seconds without anything new after which a try is given up; waits: the pauses before the next tries. */
export async function bytes(url, { idle = 20, waits = [1, 3, 9], get = fetch } = {}) {
  for (let n = 0; ; n++) {
    const stop = new AbortController(); let timer = 0, silent; const alive = () => { clearTimeout(timer); timer = setTimeout(() => { stop.abort(); silent(Error(`${url}: silent`)); }, idle * 1000); };
    const quiet = new Promise((_, no) => { silent = no; }), soon = p => Promise.race([p, quiet]); quiet.catch(() => {});
    try {
      alive(); const r = await soon(get(url, { signal: stop.signal })); if (!r.ok) throw Object.assign(Error(`${url}: HTTP ${r.status}`), { status: r.status });
      const parts = [], reader = r.body.getReader(); for (;;) { alive(); const { done, value } = await soon(reader.read()); if (done) break; parts.push(value); }
      return await new Blob(parts).arrayBuffer();
    } catch (e) { if (n >= waits.length || e.status === 404) throw e; } finally { clearTimeout(timer); }
    await new Promise(go => setTimeout(go, waits[n] * 1000));
  }
}
export const json = async (url, how) => JSON.parse(new TextDecoder().decode(await bytes(url, how)));
