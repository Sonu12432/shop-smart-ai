import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, Pause, Play, Search, Sparkles, X } from 'lucide-react';
import FlowDiagram from '../components/FlowDiagram';
import { Tabs } from '../components/ui';
import { scrollBehavior, useMedia } from '../lib/hooks';
import { FLOWS, REPO_FILE } from './workflowData';

const STEP_MS = 4500; // long enough to read each note
const ICONS = { policy: FileText, shop: Search };

export default function Workflow({ onTry }) {
  const [tab, setTab] = useState('policy');
  const flow = FLOWS.find((f) => f.value === tab);
  return (
    <main id="main" className="workflow" tabIndex={-1}>
      <div className="workflow-head">
        <h1>How a question becomes a response</h1>
        <p>The assistant uses two different pipelines. Policy questions are answered with RAG. Product search uses an LLM and SQL, without embeddings or vector search.</p>
      </div>
      <Tabs id="flow" label="Pipelines" value={tab} onChange={setTab} tabs={FLOWS.map((f) => ({ value: f.value, text: f.text, Icon: ICONS[f.value] }))} />
      <div id="flow-panel" role="tabpanel" aria-labelledby={`flow-tab-${tab}`}>
        <Pipeline key={tab} flow={flow} />
      </div>
      <section className="panel workflow-foot">
        <div>
          <h2>When Gemini is slow or down</h2>
          <p>Each text request is tried twice per model, then moves to a backup model, within 25 seconds in total. Embeddings are retried once and have no backup model, because vectors from different models cannot be compared. After that, the dashed branches take over.</p>
        </div>
        <button type="button" className="btn primary" onClick={onTry}><Sparkles size={16} aria-hidden="true" /> Try the AI assistant</button>
      </section>
    </main>
  );
}

function Pipeline({ flow }) {
  const horizontal = useMedia('(min-width: 1000px)');
  const [selected, setSelected] = useState(null);
  const [step, setStep] = useState(-1); // position in the walkthrough, -1 = not started
  const [playing, setPlaying] = useState(false);
  const root = useRef(null);
  const last = flow.walk.length - 1;

  useEffect(() => {
    if (!playing) return undefined;
    const t = setTimeout(() => (step >= last ? setPlaying(false) : setStep(step + 1)), STEP_MS);
    return () => clearTimeout(t);
  }, [playing, step, last]);

  // Keep the highlighted step on screen.
  useEffect(() => {
    if (step >= 0 || (selected && !horizontal)) root.current?.querySelector('.node.active, .node.selected')?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
  }, [step, selected, horizontal]);

  const go = (n) => { setSelected(null); setStep(n); };
  const toggle = () => { if (playing) { setPlaying(false); return; } go(step < 0 || step >= last ? 0 : step); setPlaying(true); };
  const select = (id) => { setPlaying(false); setStep(-1); setSelected(id === selected ? null : id); };
  const close = () => { setPlaying(false); setStep(-1); setSelected(null); };

  const walk = flow.walk[step];
  const activeIds = walk?.ids || [];
  const visitedIds = new Set(flow.walk.slice(0, step + 1).flatMap((w) => w.ids));
  const node = flow.nodes.find((n) => n.id === selected);
  const walkNodes = activeIds.map((id) => flow.nodes.find((n) => n.id === id));

  return (
    <div ref={root}>
      <p className="flow-intro">{flow.intro}</p>
      <div className="panel player">
        <div className="grow">
          <div className="small muted">Illustrative walkthrough. It makes no live calls and shows no real answers.</div>
          <div className="player-q">“{flow.example}”</div>
        </div>
        <div className="row gap">
          <button type="button" className="icon-btn outlined" aria-label="Previous step" disabled={step <= 0} onClick={() => { setPlaying(false); go(step - 1); }}><ChevronLeft size={18} /></button>
          <button type="button" className="btn primary" onClick={toggle}>{playing ? <><Pause size={16} aria-hidden="true" /> Pause</> : <><Play size={16} aria-hidden="true" /> {step > 0 && step < last ? 'Resume' : step >= last ? 'Play again' : 'Play'}</>}</button>
          <button type="button" className="icon-btn outlined" aria-label="Next step" disabled={step >= last} onClick={() => { setPlaying(false); go(step + 1); }}><ChevronRight size={18} /></button>
        </div>
      </div>
      <ul className="legend" aria-label="Legend">
        <li><i className="key main" /> Main path</li>
        <li><i className="key fallback" /> Fallback or branch</li>
        {flow.nodes.some((n) => n.kind === 'offline') && <li><i className="key offline" /> Prepared ahead of time</li>}
        <li className="muted">Select any step for details.</li>
      </ul>

      <FlowDiagram flow={flow} horizontal={horizontal} selected={selected} activeIds={activeIds} visitedIds={visitedIds} onSelect={select} />

      <div className="step-panel" aria-live="polite">
        {(node || walk) && (
          <div className="panel">
            <button type="button" className="icon-btn" aria-label="Close details" onClick={close}><X size={18} /></button>
            {node ? (
              <>
                <h3>{node.n && `${node.n}. `}{node.title}</h3>
                <dl>
                  <div><dt>What goes in</dt><dd>{node.in}</dd></div>
                  <div><dt>What comes out</dt><dd>{node.out}</dd></div>
                  <div><dt>Source file</dt><dd><a href={REPO_FILE + node.file} target="_blank" rel="noreferrer"><code>{node.file}</code></a></dd></div>
                </dl>
              </>
            ) : (
              <>
                <h3>{walkNodes.map((n) => `${n.n}. ${n.title}`).join(' and ')}</h3>
                <p>{walk.text}</p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
