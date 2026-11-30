import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Footer } from '../components';
import logoImage from '../assets/logo.png';

type IntroScreensProps = { onComplete: () => void };

export function IntroScreens({ onComplete }: IntroScreensProps) {
  const [page, setPage] = useState<0 | 1>(0);
  const next = () => {
    if (page === 0) setPage(1);
    else onComplete();
  };

  return <main className="intro-flow" aria-label="FRIENDS FUND introduction">
    <section key={page} className="intro-page intro-page--enter page-container">
      <div className="intro-brand"><img src={logoImage} alt="FRIENDS FUND logo" /></div>
      {page === 0 ? <div className="intro-copy">
        <p className="intro-caption">ABOUT</p>
        <h1>FRIENDS FUND</h1>
        <p className="intro-description">A private friends savings and loan fund where every cash contribution, loan and repayment is recorded transparently in one place.</p>
        <div className="intro-manager"><span>Managed by</span><strong>MD SHAHBAZ ALAM</strong></div>
        <p className="intro-disclosure">This app does not process payments. Members pay the Admin directly (cash or UPI) and the app only records what the Admin confirms.</p>
      </div> : <div className="intro-copy">
        <p className="intro-caption">DEVELOPER</p>
        <h1>INSANE <span>x</span> 4SAKEN</h1>
        <p className="intro-description">Designed and developed with care for a simple, secure and transparent fund experience.</p>
      </div>}
      <div className="intro-controls">
        <button type="button" className="intro-skip" onClick={onComplete}>Skip</button>
        <div className="intro-dots" aria-label={`Page ${page + 1} of 2`}>
          <span className={page === 0 ? 'is-active' : ''} />
          <span className={page === 1 ? 'is-active' : ''} />
        </div>
        <button type="button" className="intro-next" onClick={next} aria-label={page === 0 ? 'Next introduction page' : 'Continue to login'}>
          <ArrowRight size={22} aria-hidden="true" />
        </button>
      </div>
      <Footer />
    </section>
  </main>;
}
