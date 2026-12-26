import { Fragment, useLayoutEffect, useRef, useState } from 'react';

const TRUNK = 22; // mobile: x of the vertical main line, inside each node's left edge
const REJOIN = 74; // mobile: x where a fallback leads back to the main line

// Each route turns two boxes {x, y, w, h} into an SVG path.
const routes = {
  right(a, b) {
    const [x1, y1, x2, y2] = [a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2];
    // Meet the target at the source's height when possible, so the line stays straight.
    if (y1 > b.y + 12 && y1 < b.y + b.h - 12) return `M${x1} ${y1}H${x2}`;
    if (y2 > a.y + 12 && y2 < a.y + a.h - 12) return `M${x1} ${y2}H${x2}`;
    return `M${x1} ${y1}H${(x1 + x2) / 2}V${y2}H${x2}`;
  },
  down: (a, b, at = 0.5) => `M${a.x + a.w * at} ${a.y + a.h}V${b.y}`,
  up: (a, b, at) => `M${a.x + a.w * at} ${a.y}V${b.y + b.h}`,
  downRight: (a, b) => `M${a.x + a.w / 2} ${a.y + a.h}V${b.y + b.h / 2}H${b.x}`,
  rightUp: (a, b, at) => `M${a.x + a.w} ${a.y + a.h / 2}H${b.x + b.w * at}V${b.y + b.h}`,
  gapUp(a, b, at) { // like rightUp, but through the gaps, around the node in between
    const lane = b.y + b.h + 14;
    return `M${a.x + a.w} ${a.y + a.h / 2}H${(a.x + a.w + b.x) / 2}V${lane}H${b.x + b.w * at}V${b.y + b.h}`;
  },
  wrap(a, b) { // from the end of one row to the start of the next
    const lane = b.y - 52;
    return `M${a.x + a.w} ${a.y + a.h / 2}h14V${lane}H${b.x + b.w * 0.85}V${b.y}`;
  },
  // mobile
  trunk: (a, b) => `M${a.x + TRUNK} ${a.y + a.h}V${b.y}`,
  branch: (a, b) => `M${a.x + TRUNK + 12} ${a.y + a.h}V${b.y + b.h / 2}H${b.x}`,
  rejoin: (a, b) => `M${b.x + REJOIN} ${a.y + a.h}V${b.y}`,
  split: (a, b) => `M${b.x + b.w / 2} ${a.y + a.h}V${b.y}`,
  join: (a, b) => `M${a.x + a.w / 2} ${a.y + a.h}v10H${b.x + TRUNK}`,
};

/** HTML nodes on a CSS grid, joined by SVG lines measured from where the nodes actually are. */
export default function FlowDiagram({ flow, horizontal, selected, activeIds, visitedIds, onSelect }) {
  const box = useRef(null);
  const els = useRef({});
  const [geo, setGeo] = useState({ w: 0, h: 0, at: {} });

  useLayoutEffect(() => {
    const measure = () => {
      const at = {};
      flow.nodes.forEach(({ id }) => {
        const el = els.current[id];
        if (el) at[id] = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      });
      setGeo({ w: box.current.offsetWidth, h: box.current.offsetHeight, at });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box.current);
    Object.values(els.current).forEach((el) => el && ro.observe(el));
    return () => ro.disconnect();
  }, [flow, horizontal]);

  const cell = ([col, row, cols = 1, rows = 1]) => (horizontal ? { gridColumn: `${col} / span ${cols}`, gridRow: `${row} / span ${rows}` } : undefined);

  return (
    <div ref={box} className={`flow ${horizontal ? 'horizontal' : 'vertical'}`} style={horizontal ? { gridTemplateColumns: `repeat(${flow.columns}, minmax(0, 1fr))` } : undefined}
      role="group" aria-label={`Flow diagram: ${flow.text}`}>
      <svg className="flow-lines" width={geo.w} height={geo.h} aria-hidden="true">
        <defs>
          {['main', 'fallback', 'offline', 'lit'].map((k) => (
            <marker key={k} id={`arrow-${k}`} className={`arrow ${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8Z" /></marker>
          ))}
        </defs>
        {flow.edges.map(({ from, to, kind = 'main', d, m }) => {
          const route = horizontal ? d : m;
          const [a, b] = [geo.at[from], geo.at[to]];
          if (!route || !a || !b) return null;
          const lit = kind === 'main' && visitedIds.has(from) && visitedIds.has(to);
          return <path key={`${from}-${to}`} className={`edge ${kind}${lit ? ' lit' : ''}`} d={routes[route[0]](a, b, route[1])} markerEnd={route[0] === 'join' ? undefined : `url(#arrow-${lit ? 'lit' : kind})`} />;
        })}
      </svg>

      {flow.nodes.map((node) => {
        const lane = flow.lanes.find((l) => l.before === node.id);
        const kind = node.kind || 'main';
        const state = activeIds.includes(node.id) ? ' active' : visitedIds.has(node.id) ? ' visited' : '';
        return (
          <Fragment key={node.id}>
            {lane && <h3 className="lane" style={horizontal ? { gridRow: lane.row, gridColumn: '1 / -1' } : undefined}>{lane.text}{lane.note && <span className="muted small"> {lane.note}</span>}</h3>}
            <button type="button" ref={(el) => { els.current[node.id] = el; }} style={cell(node.at)}
              className={`node ${kind}${node.half ? ' half' : ''}${selected === node.id ? ' selected' : ''}${state}`}
              aria-pressed={selected === node.id} onClick={() => onSelect(node.id)}>
              <span className="node-title">{node.n && <span className="node-n">{node.n}</span>}{kind === 'fallback' && <span className="sr-only">Branch: </span>}{node.title}</span>
              <span className="node-short">{node.short}</span>
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}
