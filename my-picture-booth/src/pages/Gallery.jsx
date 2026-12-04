import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';

export default function Gallery() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    supabase
      .from('folder_members')
      .select('folder_id, folders(name, created_at)')
      .eq('user_id', user.id)
      .order('joined_at', { ascending: false })
      .then(({ data, error }) => (error ? setErr(error.message) : setItems(data ?? [])));
  }, [user.id]);

  async function create(folderName, invite = false) {
    setErr('');
    const { data, error } = await supabase.rpc('create_folder', { p_name: folderName });
    if (error) return setErr(error.message);
    nav(`/folder/${data}`, { state: { autoInvite: invite } });
  }

  return (
    <main className="gallery">
      <h1>PictureTime</h1>
      <section className="card form">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this folder" maxLength={60} />
        <button className="primary" onClick={() => create(name.trim() || 'Our strip')}>Create</button>
        <button className="ghost" onClick={() => create('PictureTime', true)}>Invite for PictureTime</button>
      </section>
      {err && <p className="err">{err}</p>}
      <ul className="list">
        {items.map((it) => (
          <li key={it.folder_id}>
            <Link to={`/folder/${it.folder_id}`}>{it.folders?.name ?? 'Untitled'}</Link>
          </li>
        ))}
      </ul>
      {!items.length && <p className="muted">No folders yet. Create one, then invite your person.</p>}
    </main>
  );
}
