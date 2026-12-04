import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import Gallery from './pages/Gallery';
import Booth from './pages/Booth';
import Join from './pages/Join';

export default function App() {
  const { user, error } = useAuth();
  if (error)
    return (
      <div className="center">
        <p>Turn on Anonymous sign-ins in Supabase (Authentication → Sign In / Providers).</p>
        <p className="muted">{error}</p>
      </div>
    );
  if (!user) return <div className="center"><p>Opening PictureTime…</p></div>;
  return (
    <Routes>
      <Route path="/" element={<Gallery />} />
      <Route path="/folder/:id" element={<Booth />} />
      <Route path="/join/:token" element={<Join />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
