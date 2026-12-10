import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  ShieldCheck,
  Sun,
  Moon,
  LogOut,
  User,
  Menu,
  X,
  History,
  Settings as SettingsIcon,
  Play,
  ChevronDown,
} from 'lucide-react';
import UserAvatar from './UserAvatar';

export default function Navbar() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const dropdownRef = useRef(null);

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    setMobileMenuOpen(false);
    await logout();
    navigate('/login');
  };

  const isActive = (path) => location.pathname === path;

  useEffect(() => {
    setProfileMenuOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;

    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  const displayName =
    user?.full_name ||
    user?.name ||
    (user?.email ? user.email.split('@')[0] : user?.phone) ||
    'Account';

  const identitySubtext = user?.email || user?.phone || '';

  return (
    <header className="neu-navbar" role="navigation" aria-label="Main Navigation">
      <div className="neu-navbar-inner">
        {/* Brand Logo */}
        <Link to="/" className="neu-brand">
          <div className="neu-brand-icon">
            <ShieldCheck size={26} color="var(--primary)" />
          </div>
          <span className="neu-brand-title">CodeSage AI</span>
        </Link>

        {/* Desktop Navigation Links */}
        {user ? (
          <nav className="neu-nav-links">
            <Link
              to="/app"
              className={`neu-nav-item ${isActive('/app') ? 'active' : ''}`}
            >
              <Play size={16} />
              <span>Playground</span>
            </Link>
            <Link
              to="/reviews"
              className={`neu-nav-item ${isActive('/reviews') ? 'active' : ''}`}
            >
              <History size={16} />
              <span>Reviews</span>
            </Link>
            <Link
              to="/settings"
              className={`neu-nav-item ${isActive('/settings') ? 'active' : ''}`}
            >
              <SettingsIcon size={16} />
              <span>Settings</span>
            </Link>
          </nav>
        ) : (
          <div className="neu-nav-links">
            <Link to="/" className={`neu-nav-item ${isActive('/') ? 'active' : ''}`}>
              Home
            </Link>
            <a href="#features" className="neu-nav-item">
              Features
            </a>
          </div>
        )}

        {/* Right side controls */}
        <div className="neu-nav-actions">
          {/* Theme Toggle */}
          <button
            type="button"
            className="neu-btn neu-btn-icon"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          {user ? (
            <div className="neu-profile-dropdown-wrap" ref={dropdownRef}>
              <button
                type="button"
                className="neu-profile-trigger"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                aria-label="Open profile menu"
                title={identitySubtext || displayName}
              >
                <UserAvatar user={user} size={32} />
                <span className="neu-user-name">{displayName}</span>
                <ChevronDown size={15} className={`neu-chevron ${profileMenuOpen ? 'open' : ''}`} />
              </button>

              {profileMenuOpen && (
                <div className="neu-profile-dropdown" role="menu" aria-label="User profile menu">
                  <div className="neu-dropdown-header">
                    <UserAvatar user={user} size={38} />
                    <div className="neu-dropdown-identity">
                      <strong>{displayName}</strong>
                      {identitySubtext && <span>{identitySubtext}</span>}
                    </div>
                  </div>
                  <div className="neu-dropdown-divider" />
                  <Link
                    to="/profile"
                    role="menuitem"
                    className="neu-dropdown-item"
                    onClick={() => setProfileMenuOpen(false)}
                  >
                    <User size={16} />
                    <span>My Profile</span>
                  </Link>
                  <Link
                    to="/settings"
                    role="menuitem"
                    className="neu-dropdown-item"
                    onClick={() => setProfileMenuOpen(false)}
                  >
                    <SettingsIcon size={16} />
                    <span>Account Settings</span>
                  </Link>
                  <div className="neu-dropdown-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="neu-dropdown-item danger"
                    onClick={handleLogout}
                  >
                    <LogOut size={16} />
                    <span>Logout</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="neu-auth-buttons">
              <Link to="/login" className="neu-btn neu-btn-secondary neu-btn-sm">
                Login
              </Link>
              <Link to="/register" className="neu-btn neu-btn-primary neu-btn-sm">
                Register
              </Link>
            </div>
          )}

          {/* Mobile hamburger toggle */}
          <button
            type="button"
            className="neu-btn neu-btn-icon neu-mobile-toggle"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {/* Mobile dropdown */}
      {mobileMenuOpen && (
        <div className="neu-mobile-menu">
          {user ? (
            <>
              <div className="neu-dropdown-header" style={{ paddingBottom: '8px' }}>
                <UserAvatar user={user} size={36} />
                <div className="neu-dropdown-identity">
                  <strong>{displayName}</strong>
                  {identitySubtext && <span>{identitySubtext}</span>}
                </div>
              </div>
              <Link
                to="/app"
                className={`neu-mobile-link ${isActive('/app') ? 'active' : ''}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <Play size={18} /> Playground
              </Link>
              <Link
                to="/reviews"
                className={`neu-mobile-link ${isActive('/reviews') ? 'active' : ''}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <History size={18} /> Reviews
              </Link>
              <Link
                to="/profile"
                className={`neu-mobile-link ${isActive('/profile') ? 'active' : ''}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <User size={18} /> My Profile
              </Link>
              <Link
                to="/settings"
                className={`neu-mobile-link ${isActive('/settings') ? 'active' : ''}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <SettingsIcon size={18} /> Account Settings
              </Link>
              <button
                type="button"
                className="neu-mobile-link"
                onClick={handleLogout}
              >
                <LogOut size={18} /> Logout
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="neu-mobile-link"
                onClick={() => setMobileMenuOpen(false)}
              >
                Login
              </Link>
              <Link
                to="/register"
                className="neu-mobile-link"
                onClick={() => setMobileMenuOpen(false)}
              >
                Register
              </Link>
            </>
          )}
        </div>
      )}
    </header>
  );
}
