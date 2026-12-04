import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { drawStrip, geometry, grab, loadImg } from '../lib/strip';

const T = Math.PI * 2;
const TOOLS = [['hat', 'Top hat'], ['monocle', 'Monocle'], ['googly', 'Googly eyes'], ['mustache', 'Mustache']];
const FILTERS = [['none', 'Original'], ['bw', 'Black & white'], ['sepia', 'Sepia'], ['pop', 'Pop']];
const key = (side, idx) => `${side}-${idx}`;
const emptyIndex = (imgs, side, n) => {
  for (let i = 0; i < n; i++) if (!imgs[key(side, i)]) return i;
  return null;
};

export default function Booth() {
  const { id } = useParams();
  const { state } = useLocation();
  const { user } = useAuth();

  const [folder, setFolder] = useState(null);
  const [members, setMembers] = useState([]);
  const [images, setImages] = useState({});
  const [myProps, setMyProps] = useState([]);
  const [camOn, setCamOn] = useState(false);
  const [tg, setTg] = useState(null);
  const [sel, setSel] = useState(null);
  const [arm, setArm] = useState(null);
  const [layout, setLayout] = useState('both');
  const [tab, setTab] = useState('look');
  const [remote, setRemote] = useState({ camOn: false, tg: null });
  const [tick, setTick] = useState(0);
  const [fontsReady, setFontsReady] = useState(false);
  const [invite, setInvite] = useState('');
  const [note, setNote] = useState('');
  const [flashKey, setFlashKey] = useState(0);
  const [saveUrl, setSaveUrl] = useState('');

  const canvasRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const liveRef = useRef({ left: null, right: null });
  const chanRef = useRef(null);
  const subbed = useRef(false);
  const dragRef = useRef(null);
  const autoRan = useRef(false);
  const noteTimer = useRef(null);

  const mySide = members.find((m) => m.user_id === user.id)?.side ?? null;
  const partnerProps = members.find((m) => m.user_id !== user.id)?.props ?? [];
  const rows = folder?.rows ?? 4;
  const filter = folder?.filter ?? 'none';
  const waiting = members.length < 2;

  // Refs the timers and channel callbacks read, so they never see stale state.
  const latestRef = useRef({});
  latestRef.current = { mySide, tg, camOn, rows };
  const propsRef = useRef(myProps);
  propsRef.current = myProps;

  function say(msg) {
    setNote(msg);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(''), 3500);
  }

  // 1. Load folder, members, photos once.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [f, m, p] = await Promise.all([
        supabase.from('folders').select('id,name,rows,filter').eq('id', id).maybeSingle(),
        supabase.from('folder_members').select('user_id,side,props').eq('folder_id', id),
        supabase.from('photos').select('side,idx,image').eq('folder_id', id),
      ]);
      if (!alive) return;
      if (!f.data) return setNote('This PictureTime is not available to you.');
      setFolder(f.data);
      setMembers(m.data ?? []);
      setMyProps((m.data ?? []).find((x) => x.user_id === user.id)?.props ?? []);
      const imgs = {};
      for (const row of p.data ?? []) {
        try { imgs[key(row.side, row.idx)] = await loadImg(row.image); } catch { /* skip a bad image */ }
      }
      if (alive) setImages(imgs);
    })();
    return () => { alive = false; };
  }, [id, user.id]);

  // 2. Database changes: photos, settings and members, live for both people.
  useEffect(() => {
    const reloadMembers = async () => {
      const { data } = await supabase.from('folder_members').select('user_id,side,props').eq('folder_id', id);
      if (data) setMembers(data);
    };
    const ch = supabase
      .channel(`db:${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'photos', filter: `folder_id=eq.${id}` }, async ({ eventType, new: n, old: o }) => {
        if (eventType === 'DELETE') {
          if (o.folder_id && o.folder_id !== id) return;
          return setImages((s) => { const c = { ...s }; delete c[key(o.side, o.idx)]; return c; });
        }
        try {
          const im = await loadImg(n.image);
          setImages((s) => ({ ...s, [key(n.side, n.idx)]: im }));
        } catch { /* ignore a bad frame */ }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'folder_members', filter: `folder_id=eq.${id}` }, reloadMembers)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'folders', filter: `id=eq.${id}` }, ({ new: n }) =>
        setFolder((f) => ({ ...f, rows: n.rows, filter: n.filter })))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id]);

  // 3. Private room: presence (side, camera, selected frame) and live frames.
  function track() {
    const c = chanRef.current, l = latestRef.current;
    if (c && subbed.current) c.track({ side: l.mySide, camOn: l.camOn, tg: l.tg });
  }
  useEffect(() => { track(); }, [mySide, camOn, tg]);

  useEffect(() => {
    const ch = supabase.channel(`room:${id}`, {
      config: { private: true, presence: { key: user.id }, broadcast: { self: false } },
    });
    chanRef.current = ch;
    ch.on('presence', { event: 'sync' }, () => {
        const st = ch.presenceState();
        let r = { camOn: false, tg: null };
        for (const [k, metas] of Object.entries(st)) {
          if (k === user.id) continue;
          for (const meta of metas) if (meta.side) r = { camOn: !!meta.camOn, tg: typeof meta.tg === 'number' ? meta.tg : null };
        }
        setRemote(r);
      })
      .on('broadcast', { event: 'live' }, async ({ payload }) => {
        if (!payload || payload.side === latestRef.current.mySide) return;
        try {
          liveRef.current[payload.side] = await loadImg(payload.img);
          setTick((t) => t + 1);
        } catch { /* skip this frame */ }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') { subbed.current = true; track(); }
      });
    return () => {
      subbed.current = false;
      chanRef.current = null;
      supabase.removeChannel(ch);
    };
  }, [id, user.id]);

  // 4. While the camera is on, send small frames to the room.
  useEffect(() => {
    if (!camOn) return;
    const t = setInterval(() => {
      const v = videoRef.current, l = latestRef.current;
      if (!v || !l.mySide) return;
      const c = grab(v, 320, 240);
      if (!c) return;
      liveRef.current[l.mySide] = c;
      if (l.tg !== null && subbed.current && chanRef.current) {
        chanRef.current.send({ type: 'broadcast', event: 'live', payload: { side: l.mySide, img: c.toDataURL('image/jpeg', 0.5) } });
      }
      setTick((x) => x + 1);
    }, 200);
    return () => clearInterval(t);
  }, [camOn]);

  // 5. Stop the camera when leaving the page.
  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  // 6. Redraw once the display fonts are ready.
  useEffect(() => {
    Promise.all([
      document.fonts.load('700 76px "Cormorant Garamond"'),
      document.fonts.load('500 20px "DM Sans"'),
    ]).catch(() => {}).then(() => setFontsReady(true));
  }, []);

  // 7. Draw the strip whenever anything visible changes.
  useEffect(() => {
    if (!canvasRef.current || !mySide) return;
    drawStrip(canvasRef.current, {
      mine: mySide, layout, rows, filter, images,
      live: liveRef.current,
      view: { mine: { camOn, tg }, remote },
      props: { mine: myProps, remote: partnerProps },
      sel,
    });
  }, [mySide, layout, rows, filter, images, tick, camOn, tg, remote, myProps, partnerProps, sel, fontsReady]);

  // 8. Gallery's "Invite for PictureTime" asks for an invite straight away.
  async function makeInvite() {
    const { data, error } = await supabase.rpc('create_invite', { p_folder: id });
    if (error) return say(error.message);
    setInvite(`${window.location.origin}/join/${data}`);
  }
  useEffect(() => {
    if (waiting && state?.autoInvite && !autoRan.current && folder) {
      autoRan.current = true;
      makeInvite();
    }
  }, [waiting, folder]);

  // Camera
  async function toggleCam() {
    if (camOn) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      videoRef.current.srcObject = null;
      if (mySide) liveRef.current[mySide] = null;
      setCamOn(false);
      setTg(null);
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = s;
      videoRef.current.srcObject = s;
      setCamOn(true);
      if (tg === null) setTg(emptyIndex(images, mySide, rows));
    } catch {
      say('Camera blocked. Allow it in your browser and try again.');
    }
  }

  // Shooting
  async function shoot() {
    const i = tg !== null && !images[key(mySide, tg)] ? tg : emptyIndex(images, mySide, rows);
    if (i === null) return say('Your side is full. Retake a frame or add a row.');
    const c = grab(videoRef.current, 640, 480);
    if (!c) return say('Camera is warming up, try again.');
    const url = c.toDataURL('image/jpeg', 0.82);
    const next = { ...images, [key(mySide, i)]: c };
    setImages(next);
    setTg(emptyIndex(next, mySide, rows));
    setFlashKey((k) => k + 1);
    const { error } = await supabase
      .from('photos')
      .upsert({ folder_id: id, side: mySide, idx: i, image: url }, { onConflict: 'folder_id,side,idx' });
    if (error) say(error.message);
  }

  const saveProps = (items) =>
    supabase.from('folder_members').update({ props: items }).eq('folder_id', id).eq('user_id', user.id);
  const saveSettings = (patch) => {
    setFolder((f) => ({ ...f, ...patch }));
    supabase.from('folders').update(patch).eq('id', id).then(({ error }) => error && say(error.message));
  };
  const setRows = (n) => {
    const r = Math.min(6, Math.max(1, n));
    if (tg !== null && tg >= r) setTg(null);
    saveSettings({ rows: r });
  };

  async function retake() {
    if (tg === null || !images[key(mySide, tg)]) return;
    const i = tg;
    setImages((s) => { const c = { ...s }; delete c[key(mySide, i)]; return c; });
    const next = myProps.filter((p) => p.idx !== i);
    setMyProps(next);
    setSel(null);
    await supabase.from('photos').delete().eq('folder_id', id).eq('side', mySide).eq('idx', i);
    await saveProps(next);
  }

  async function clearSide() {
    setImages((s) => Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith(`${mySide}-`))));
    setMyProps([]);
    setSel(null);
    setSaveUrl('');
    setTg(camOn ? 0 : null);
    await supabase.from('photos').delete().eq('folder_id', id).eq('side', mySide);
    await saveProps([]);
  }

  // Props and frames: pointer handling on your own side only
  const toStrip = (e) => {
    const c = canvasRef.current, r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
  };
  function hitAt(p) {
    const g = geometry(layout, mySide, rows);
    for (let i = myProps.length - 1; i >= 0; i--) {
      const q = myProps[i];
      if (q.idx >= rows) continue;
      const c = g.cells.find((x) => x.side === mySide && x.idx === q.idx);
      if (!c) continue;
      const s = c.h * 0.34 * (q.s || 1), x = c.x + q.x * c.w, y = c.y + q.y * c.h;
      if (Math.hypot(p.x - x, p.y - y) < s * 0.8) return { prop: i };
    }
    const cell = g.cells.find((c) => p.x >= c.x && p.x < c.x + c.w && p.y >= c.y && p.y < c.y + c.h);
    return cell ? { cell } : null;
  }
  function onDown(e) {
    if (!mySide) return;
    const p = toStrip(e), h = hitAt(p);
    if (!h) return setSel(null);
    if (h.prop !== undefined) {
      setSel(h.prop); dragRef.current = h.prop;
      canvasRef.current.setPointerCapture(e.pointerId);
      return;
    }
    const { cell } = h;
    if (cell.side !== mySide) return say("That's your partner's side.");
    if (arm && images[key(mySide, cell.idx)]) {
      const pr = { type: arm, idx: cell.idx, x: (p.x - cell.x) / cell.w, y: (p.y - cell.y) / cell.h, s: 1, seed: Math.random() * T };
      const next = [...myProps, pr];
      setMyProps(next);
      setSel(next.length - 1);
      dragRef.current = next.length - 1;
      saveProps(next);
      canvasRef.current.setPointerCapture(e.pointerId);
      return;
    }
    setSel(null);
    setTg(cell.idx);
  }
  function onMove(e) {
    if (dragRef.current === null) return;
    const p = toStrip(e), g = geometry(layout, mySide, rows);
    const c = g.cells.find((x) => x.side === mySide && p.x >= x.x && p.x < x.x + x.w && p.y >= x.y && p.y < x.y + x.h);
    if (!c || !images[key(mySide, c.idx)]) return;
    const d = dragRef.current;
    setMyProps((list) => list.map((q, i) => (i === d ? { ...q, idx: c.idx, x: (p.x - c.x) / c.w, y: (p.y - c.y) / c.h } : q)));
  }
  function onUp() {
    if (dragRef.current !== null) {
      dragRef.current = null;
      saveProps(propsRef.current);
    }
  }
  function resize(delta) {
    if (sel === null) return;
    const next = myProps.map((q, i) => (i === sel ? { ...q, s: Math.min(2.2, Math.max(0.4, (q.s || 1) + delta)) } : q));
    setMyProps(next);
    saveProps(next);
  }
  function removeProp() {
    if (sel === null) return;
    const next = myProps.filter((_, i) => i !== sel);
    setMyProps(next);
    setSel(null);
    saveProps(next);
  }

  if (note && !folder) return <div className="center"><p>{note}</p><Link to="/">Back to folders</Link></div>;
  if (!folder || !mySide) return <div className="center"><p>Loading…</p></div>;

  const status = waiting
    ? `You're on the ${mySide}. Waiting for your partner.`
    : `Connected · you're on the ${mySide}${remote.camOn ? ' · partner camera on' : ''}`;
  const hint = arm
    ? `Tap a filled frame on your side to add the ${arm}. Drag it to move.`
    : !camOn
      ? 'Turn the camera on. Your live view shows in the frame you pick.'
      : tg === null
        ? 'Every frame on your side is full. Retake one or add a row.'
        : images[key(mySide, tg)]
          ? 'Tap Retake to clear this frame.'
          : 'Tap the shutter to fill this frame.';
  const canShoot = camOn && ((tg !== null && !images[key(mySide, tg)]) || emptyIndex(images, mySide, rows) !== null);

  return (
    <div className="booth">
      <header className="top">
        <Link to="/" className="ghost">Folders</Link>
        <p className="status">{status}</p>
        <span />
      </header>

      {waiting && (
        <section className="wait">
          {invite ? (
            <>
              <p>Send this link to your partner:</p>
              <code>{invite}</code>
              <button className="ghost" onClick={() => navigator.clipboard?.writeText(invite)}>Copy link</button>
            </>
          ) : (
            <button className="primary" onClick={makeInvite}>Create invite link</button>
          )}
          <p className="muted">They tap the link and they are in. No password needed.</p>
        </section>
      )}

      <main className="stage">
        <div className="strip-wrap">
          <canvas
            ref={canvasRef}
            className={`strip ${fontsReady ? 'on' : ''}`}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
          <p className="hint">{note || hint}</p>
          <div className="row">
            <button className="ghost" onClick={() => setSaveUrl(canvasRef.current.toDataURL('image/png'))}>Get image</button>
            {saveUrl && <a className="ghost" href={saveUrl} download="picturetime.png">Save image</a>}
          </div>
        </div>
      </main>

      <nav className="dock">
        <div className="tabs">
          {[['look', 'Look'], ['bag', 'The bag'], ['frames', 'Frames']].map(([t, label]) => (
            <button key={t} className="tab" aria-pressed={tab === t} onClick={() => setTab(t)}>{label}</button>
          ))}
        </div>

        {tab === 'look' && (
          <div className="chips">
            {FILTERS.map(([v, label]) => (
              <button key={v} className="chip" aria-pressed={filter === v} onClick={() => saveSettings({ filter: v })}>{label}</button>
            ))}
          </div>
        )}

        {tab === 'bag' && (
          <div className="chips">
            {TOOLS.map(([v, label]) => (
              <button key={v} className="chip" aria-pressed={arm === v} onClick={() => setArm(arm === v ? null : v)}>{label}</button>
            ))}
            <button className="chip" disabled={sel === null} onClick={() => resize(0.2)}>Bigger</button>
            <button className="chip" disabled={sel === null} onClick={() => resize(-0.2)}>Smaller</button>
            <button className="chip" disabled={sel === null} onClick={removeProp}>Remove</button>
          </div>
        )}

        {tab === 'frames' && (
          <div className="chips">
            {[['both', 'Both sides'], ['mine', 'Mine only']].map(([v, label]) => (
              <button key={v} className="chip" aria-pressed={layout === v} onClick={() => setLayout(v)}>{label}</button>
            ))}
            <button className="chip" disabled={rows <= 1} onClick={() => setRows(rows - 1)}>−</button>
            <strong className="count">{rows}</strong>
            <button className="chip" disabled={rows >= 6} onClick={() => setRows(rows + 1)}>+</button>
            <button className="chip" onClick={clearSide}>Clear my side</button>
          </div>
        )}

        <div className="bar">
          <button className="chip" aria-pressed={camOn} onClick={toggleCam}>
            <span className={`dot ${camOn ? 'on' : ''}`} />
            {camOn ? 'Camera on' : 'Camera off'}
          </button>
          <button className="shutter" aria-label="Shoot" disabled={!canShoot} onClick={shoot} />
          <button className="chip" disabled={tg === null || !images[key(mySide, tg)]} onClick={retake}>Retake</button>
        </div>
      </nav>

      <video ref={videoRef} className="cam" playsInline muted autoPlay />
      {flashKey > 0 && <div key={flashKey} className="flash" />}
    </div>
  );
}
