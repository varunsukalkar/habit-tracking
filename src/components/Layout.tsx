import { NavLink, Outlet } from 'react-router-dom';
import { CalendarDays, LayoutDashboard, LineChart, ListChecks, PenLine, Settings as Cog } from 'lucide-react';
import { useAuth } from '../data/AuthContext';

const LINKS = [
  { to: '/', label: 'Dashboard', Icon: LayoutDashboard, end: true },
  { to: '/log', label: 'Log', Icon: PenLine },
  { to: '/calendar', label: 'Calendar', Icon: CalendarDays },
  { to: '/activities', label: 'Activities', Icon: ListChecks },
  { to: '/settings', label: 'Settings', Icon: Cog },
];

export default function Layout() {
  const { user, signOut } = useAuth();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <LineChart size={16} aria-hidden />
          </span>
          LifeMetrics
        </div>
        <nav className="nav" aria-label="Main">
          {LINKS.map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end}>
              <Icon size={18} aria-hidden />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot stack">
          <span className="small faint" style={{ wordBreak: 'break-all' }}>
            {user?.email}
          </span>
          <button className="btn sm" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="main" id="main">
        <Outlet />
      </main>
    </div>
  );
}
