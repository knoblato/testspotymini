<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Minimal Spotify Remote — Web</title>
  <style>
    /* Very minimal, centered layout */
    :root{font-family:Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial;color:#111}
    html,body{height:100%;margin:0;background:#fff}
    .wrap{min-height:100%;display:flex;align-items:center;justify-content:center;padding:24px}
    .card{width:100%;max-width:760px;border:1px solid #e6e6e6;border-radius:10px;padding:18px;box-shadow:0 6px 18px rgba(0,0,0,0.04)}
    h1{margin:0 0 8px;font-size:18px}
    .muted{color:#666;font-size:13px}
    .row{display:flex;gap:8px}
    input[type=text]{flex:1;padding:8px;border:1px solid #ddd;border-radius:6px}
    button{padding:8px 10px;border:1px solid #ccc;border-radius:6px;background:#fafafa;cursor:pointer}
    select{padding:8px;border-radius:6px;border:1px solid #ddd}
    .track{display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-top:1px solid #f1f1f1}
    .small{font-size:13px;color:#444}
    .tiny{font-size:12px;color:#777}
    .controls{display:flex;gap:6px;margin-top:12px}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card" role="application">
      <header style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
        <div>
          <h1>Minimal Spotify Remote — Web</h1>
          <div class="muted">Remote-only web client (no local playback)</div>
        </div>
        <div id="auth-area"></div>
      </header>

      <main>
        <section style="margin-bottom:12px">
          <label class="tiny">Remote device</label>
          <div style="margin-top:6px">
            <select id="device-select"><option value="">— choose device —</option></select>
          </div>
        </section>

        <section class="controls">
          <button id="prev">Prev</button>
          <button id="play">Play</button>
          <button id="next">Next</button>
          <div id="now" class="tiny" style="margin-left:auto">Not connected</div>
        </section>

        <section style="margin-top:16px">
          <form id="search-form" class="row">
            <input id="q" type="text" placeholder="Search tracks or artists" autocomplete="off" />
            <button type="submit">Search</button>
          </form>

          <div id="results" style="margin-top:10px"></div>
        </section>

        <div id="status" class="tiny" style="margin-top:12px;color:#666">Status: idle</div>
      </main>

      <footer style="margin-top:14px" class="tiny muted">Instructions: register an app in the Spotify Developer Dashboard and set Redirect URI to this page origin. Replace CLIENT_ID below.</footer>
    </div>
  </div>

  <script>
    // --- CONFIG ---
    const CLIENT_ID = 'REPLACE_WITH_YOUR_SPOTIFY_CLIENT_ID';
    const REDIRECT_URI = location.origin + location.pathname; // must be registered
    const SCOPES = [
      'user-read-playback-state',
      'user-modify-playback-state',
      'user-read-currently-playing',
      'user-read-email',
      'user-read-private'
    ].join(' ');

    // Minimal helper functions for PKCE
    function dec2hex(dec){return ('0' + dec.toString(16)).substr(-2)}
    function generateRandomString(len){const arr=new Uint8Array(len||32);crypto.getRandomValues(arr);return Array.from(arr).map(dec2hex).join('')}

    async function sha256(buffer){
      const msgUint8=new TextEncoder().encode(buffer);
      const hashBuffer=await crypto.subtle.digest('SHA-256', msgUint8);
      return new Uint8Array(hashBuffer);
    }
    function base64UrlEncode(buf){
      let s='';for(let i=0;i<buf.byteLength;i++) s+=String.fromCharCode(buf[i]);
      return btoa(s).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
    }

    async function makeCodeChallenge(verifier){const hashed=await sha256(verifier);return base64UrlEncode(hashed)}

    // --- Token storage (session) ---
    function saveToken(t){sessionStorage.setItem('spotify_token', JSON.stringify(t))}
    function loadToken(){try{return JSON.parse(sessionStorage.getItem('spotify_token'))}catch(e){return null}}
    function clearAuth(){sessionStorage.removeItem('spotify_token');sessionStorage.removeItem('pkce_verifier')}

    // --- Simple API fetch wrapper ---
    async function api(path, method='GET', body=null){
      const tok = loadToken(); if(!tok) throw new Error('not authenticated');
      if(Date.now() > (tok.expires_at || 0)) throw new Error('token expired');
      const headers = { 'Authorization': 'Bearer ' + tok.access_token };
      if(body && !(body instanceof FormData)) headers['Content-Type']='application/json';
      const res = await fetch('https://api.spotify.com/v1' + path, { method, headers, body: body?JSON.stringify(body):undefined });
      if(res.status===204) return null;
      if(!res.ok){const txt=await res.text();throw new Error(res.status + ' ' + txt)}
      return res.json();
    }

    // --- UI elements ---
    const authArea = document.getElementById('auth-area');
    const deviceSelect = document.getElementById('device-select');
    const statusEl = document.getElementById('status');
    const nowEl = document.getElementById('now');
    const resultsEl = document.getElementById('results');

    function setStatus(s){statusEl.textContent = 'Status: ' + s}

    // --- Auth flow (PKCE) ---
    async function startAuth(){
      const verifier = generateRandomString(64);
      const challenge = await makeCodeChallenge(verifier);
      sessionStorage.setItem('pkce_verifier', verifier);
      const state = generateRandomString(16);
      const params = new URLSearchParams({
        response_type:'code',
        client_id:CLIENT_ID,
        scope:SCOPES,
        redirect_uri:REDIRECT_URI,
        state,
        code_challenge_method:'S256',
        code_challenge:challenge
      });
      location.href = 'https://accounts.spotify.com/authorize?' + params.toString();
    }

    async function finishAuthFromUrl(){
      const u = new URL(location.href);
      const code = u.searchParams.get('code');
      if(!code) return;
      const verifier = sessionStorage.getItem('pkce_verifier');
      if(!verifier) return setStatus('Missing PKCE verifier');

      const body = new URLSearchParams();
      body.append('client_id', CLIENT_ID);
      body.append('grant_type', 'authorization_code');
      body.append('code', code);
      body.append('redirect_uri', REDIRECT_URI);
      body.append('code_verifier', verifier);

      try{
        setStatus('Exchanging code...');
        const resp = await fetch('https://accounts.spotify.com/api/token', { method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body: body.toString() });
        if(!resp.ok) { const t = await resp.text(); throw new Error(t) }
        const data = await resp.json();
        const now = Date.now();
        const item = { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: now + (data.expires_in||3600)*1000 };
        saveToken(item);
        setStatus('Authenticated');
        // remove query params cleanly
        history.replaceState({}, '', REDIRECT_URI + location.hash);
        renderAuth();
        pollDevicesAndPlayback();
      }catch(err){setStatus('Auth error: ' + err.message)}
    }

    function renderAuth(){
      const tok = loadToken();
      authArea.innerHTML = '';
      if(!tok){
        const btn = document.createElement('button'); btn.textContent='Connect Spotify'; btn.onclick = startAuth; authArea.appendChild(btn);
      } else {
        const btn = document.createElement('button'); btn.textContent='Logout'; btn.onclick = ()=>{clearAuth(); renderAuth(); setStatus('logged out'); deviceSelect.innerHTML='<option>— choose device —</option>'; resultsEl.innerHTML=''; nowEl.textContent='Not connected'}; authArea.appendChild(btn);
      }
    }

    // --- Playback and devices ---
    async function pollDevicesAndPlayback(){
      const tok = loadToken(); if(!tok) return;
      try{
        const devs = await api('/me/player/devices');
        deviceSelect.innerHTML = '<option value="">— choose device —</option>' + (devs.devices||[]).map(d => `<option value="${d.id}">${d.name}${d.is_active?' (active)':''}</option>`).join('');
        const pb = await api('/me/player');
        if(pb && pb.item){ nowEl.textContent = pb.item.name + ' — ' + (pb.item.artists||[]).map(a=>a.name).join(', '); }
        else nowEl.textContent = 'Nothing playing';
        setStatus('OK');
      }catch(err){ setStatus('Devices/Playback fetch failed: ' + err.message) }
    }

    // Controls
    async function startPlayback(uris){
      setStatus('Sending play');
      try{
        const body = {};
        if(uris) body.uris = uris;
        const devId = deviceSelect.value ? '?device_id=' + encodeURIComponent(deviceSelect.value) : '';
        await api('/me/player/play' + devId, 'PUT', body);
        setTimeout(pollDevicesAndPlayback, 600);
      }catch(err){setStatus('Play failed: ' + err.message)}
    }
    async function pausePlayback(){ try{ const devId = deviceSelect.value ? '?device_id=' + encodeURIComponent(deviceSelect.value) : ''; await api('/me/player/pause' + devId, 'PUT'); setTimeout(pollDevicesAndPlayback,600);}catch(err){setStatus('Pause failed: '+err.message)} }
    async function next(){ try{ const devId = deviceSelect.value ? '?device_id=' + encodeURIComponent(deviceSelect.value) : ''; await api('/me/player/next' + devId, 'POST'); setTimeout(pollDevicesAndPlayback,600);}catch(err){setStatus('Next failed: '+err.message)} }
    async function previous(){ try{ const devId = deviceSelect.value ? '?device_id=' + encodeURIComponent(deviceSelect.value) : ''; await api('/me/player/previous' + devId, 'POST'); setTimeout(pollDevicesAndPlayback,600);}catch(err){setStatus('Prev failed: '+err.message)} }

    // Search
    document.getElementById('search-form').addEventListener('submit', async (e)=>{
      e.preventDefault(); const q = document.getElementById('q').value.trim(); if(!q) return; setStatus('Searching...');
      try{
        const params = new URLSearchParams({ q, type:'track', limit:10 });
        const res = await api('/search?' + params.toString());
        const tracks = (res.tracks && res.tracks.items) || [];
        resultsEl.innerHTML = tracks.map(t=>`<div class="track"><div><div class="small">${t.name}</div><div class="tiny">${t.artists.map(a=>a.name).join(', ')} — ${Math.floor(t.duration_ms/1000)}s</div></div><div><button data-uri="${t.uri}">Play</button></div></div>`).join('');
        // attach events
        resultsEl.querySelectorAll('button[data-uri]').forEach(b=>b.addEventListener('click', ()=>startPlayback([b.getAttribute('data-uri')])));
        setStatus('Search complete');
      }catch(err){ setStatus('Search error: ' + err.message) }
    });

    // buttons
    document.getElementById('play').addEventListener('click', async ()=>{
      const tok = loadToken(); if(!tok) return startAuth();
      // toggle play/pause based on current playback state if available (simple): attempt to fetch and decide
      try{
        const pb = await api('/me/player');
        if(pb && pb.is_playing) await pausePlayback(); else await startPlayback();
      }catch(err){ setStatus('Play toggle failed: ' + err.message) }
    });
    document.getElementById('prev').addEventListener('click', previous);
    document.getElementById('next').addEventListener('click', next);

    // Polling interval
    let pollInterval = null;
    function startPolling(){ if(pollInterval) clearInterval(pollInterval); pollInterval = setInterval(()=>{ if(loadToken()) pollDevicesAndPlayback(); }, 5000); }

    // Init
    renderAuth();
    finishAuthFromUrl().then(()=>{startPolling(); pollDevicesAndPlayback();}).catch(()=>{});

  </script>
</body>
</html>
