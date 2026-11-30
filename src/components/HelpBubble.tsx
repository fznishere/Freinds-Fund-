import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context';

export function HelpBubble() {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const viewport = window.visualViewport;
    let baseLayoutHeight = window.innerHeight;
    let baseVisualHeight = viewport?.height ?? window.innerHeight;
    let restingTop = buttonRef.current?.getBoundingClientRect().top ?? 0;
    const updatePosition = () => {
      const button = buttonRef.current;
      if (!button) return;
      button.style.setProperty('--help-keyboard-shift', '0px');
      const visualOffset = viewport?.offsetTop ?? 0;
      const top = button.getBoundingClientRect().top + visualOffset;
      const keyboardHeight = Math.max(
        baseLayoutHeight - window.innerHeight,
        baseVisualHeight - (viewport?.height ?? window.innerHeight) - visualOffset,
      );
      if (keyboardHeight > 100) {
        button.style.setProperty('--help-keyboard-shift', `${restingTop - top}px`);
      } else {
        restingTop = top;
        baseLayoutHeight = window.innerHeight;
        baseVisualHeight = viewport?.height ?? window.innerHeight;
      }
    };
    const updateSoon = () => window.requestAnimationFrame(updatePosition);
    viewport?.addEventListener('resize', updateSoon);
    viewport?.addEventListener('scroll', updateSoon);
    window.addEventListener('resize', updateSoon);
    return () => {
      viewport?.removeEventListener('resize', updateSoon);
      viewport?.removeEventListener('scroll', updateSoon);
      window.removeEventListener('resize', updateSoon);
    };
  }, []);

  if (profile?.role === 'admin' || location.pathname.startsWith('/help')) return null;

  return <button
    ref={buttonRef}
    type="button"
    className="help-bubble"
    aria-label="Open Help & Support"
    title="Help & Support"
    onClick={() => navigate('/help')}
  >
    <svg className="help-bubble__icon" width="25" height="25" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <circle cx="13" cy="10" r="5" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M4.5 25.5c.9-5.1 4-7.7 8.5-7.7s7.1 2.1 8.1 6.1" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="24.5" cy="23.5" r="6.3" fill="currentColor" />
      <path d="M22.1 20.4c.3-.4.8-.4 1.1-.1l.9 1.1c.2.3.2.6 0 .9l-.5.7c.4.8 1 1.4 1.8 1.8l.7-.5c.3-.2.6-.2.9 0l1.1.9c.3.3.3.8-.1 1.1l-.6.5c-.5.4-1.1.5-1.7.3-2.6-.9-4.5-2.8-5.4-5.4-.2-.6-.1-1.2.3-1.7z" fill="#07101a" />
    </svg>
    <span>HELP</span>
  </button>;
}
