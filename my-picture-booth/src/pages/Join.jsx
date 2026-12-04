import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';

export default function Join() {
  const { token } = useParams();
  const nav = useNavigate();
  const [err, setErr] = useState('');

  useEffect(() => {
    supabase.rpc('accept_invite', { p_token: token }).then(({ data, error }) => {
      if (error) setErr(error.message);
      else nav(`/folder/${data}`, { replace: true });
    });
  }, [token, nav]);

  return <div className="center">{err ? <p>{err}</p> : <p>Joining your PictureTime…</p>}</div>;
}
