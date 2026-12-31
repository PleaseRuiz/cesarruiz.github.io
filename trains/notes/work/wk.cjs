// Drives WebKitGTK's MiniBrowser over WebDriver, without any connection to the outside.
const { spawn } = require('child_process'), fs = require('fs'), wait = ms => new Promise(r => setTimeout(r, ms));
module.exports = async ({ w = 900, h = 700, port = 4455, display = 97 } = {}) => {
  const env = { ...process.env, DISPLAY: ':' + display, WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1', LIBGL_ALWAYS_SOFTWARE: '1', GDK_BACKEND: 'x11', NO_AT_BRIDGE: '1' }; for (const k of Object.keys(env)) if (/proxy/i.test(k)) delete env[k];
  const x = spawn('Xvfb', [':' + display, '-screen', '0', '2000x1400x24', '+extension', 'GLX'], { stdio: 'ignore' }); await wait(700);
  const d = spawn('WebKitWebDriver', ['--port=' + port], { env, stdio: ['ignore', 'ignore', fs.openSync('driver.log', 'w')] }); await wait(700);
  const call = async (method, path, body) => { const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' } }), j = await r.json(); if (j.value?.error) throw Error(j.value.error + ': ' + j.value.message); return j.value; };
  const { sessionId, capabilities } = await call('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } } }), S = '/session/' + sessionId;
  await call('POST', S + '/timeouts', { script: 60000, pageLoad: 60000, implicit: 0 }); await call('POST', S + '/window/rect', { x: 0, y: 0, width: w, height: h });
  return { capabilities, wait, call: (m, p, b) => call(m, S + p, b), go: url => call('POST', S + '/url', { url }), run: (f, ...args) => call('POST', S + '/execute/async', { script: `const done = arguments[arguments.length - 1]; Promise.resolve((${f})(...[].slice.call(arguments, 0, -1))).then(v => done({ v }), e => done({ e: String(e && e.stack || e) }));`, args }).then(r => { if (r.e) throw Error(r.e); return r.v; }),
    size: (w, h) => call('POST', S + '/window/rect', { x: 0, y: 0, width: w, height: h }), shot: async f => fs.writeFileSync(f, Buffer.from(await call('GET', S + '/screenshot'), 'base64')),
    async close() { await call('DELETE', S).catch(() => {}); d.kill(); x.kill(); } };
};
