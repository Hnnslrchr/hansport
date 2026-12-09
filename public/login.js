const f = document.getElementById('f'), err = document.getElementById('err'), go = document.getElementById('go');
f.addEventListener('submit', async (e) => {
  e.preventDefault(); err.textContent = ''; go.disabled = true; go.textContent = 'Prüfe …';
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('pw').value }), credentials: 'same-origin' });
    const j = await r.json().catch(() => null);
    if (r.ok) { location.replace('/'); return; }
    err.textContent = (j && j.error && j.error.message) || 'Anmeldung fehlgeschlagen.';
  } catch (x) { err.textContent = 'Keine Verbindung.'; }
  go.disabled = false; go.textContent = 'Anmelden';
});
