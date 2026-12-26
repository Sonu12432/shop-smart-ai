import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';

export default function Intro({ onTryAssistant }) {
  return (
    <section className="intro" aria-labelledby="intro-title">
      <h1 id="intro-title">Shop by asking. Get answers you can check.</h1>
      <p>ShopSmart AI is a demo online store with a built-in AI assistant. Describe what you need in plain English and it filters and ranks the catalog, with a reason for each pick. Ask about returns, refunds, shipping or warranty and it answers from the store's policy documents, showing its sources.</p>
      <div className="intro-actions">
        <button type="button" className="btn primary" onClick={onTryAssistant}><Sparkles size={16} aria-hidden="true" /> Try the AI assistant</button>
        <Link className="btn" to="/workflow">See how it works <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      <p className="small muted intro-notes">
        <span>React · Node/Express · Supabase Postgres + pgvector · Google Gemini</span>
        <span>Demo project. Payment and delivery are simulated.</span>
      </p>
    </section>
  );
}
