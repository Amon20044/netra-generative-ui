import report from './geometry-results.json';

const labels:Record<string,string>={box:'Box',cylinder:'Cylinder',assembly:'16 parts',bore:'Through hole',blind:'Blind pocket',edge:'Edge cut',cross:'Side bore',compound:'Two holes'};
export function Measurements(){
  return <figure className="not-prose measure">
    <figcaption>Median time to build and export <small>milliseconds · lower is better</small></figcaption>
    <p><i/> Netra <i/> Sculta WASM</p>
    {Object.entries(labels).map(([kind,label])=>{
      const rows=report.rows.filter(r=>r.kind===kind);
      const max=Math.max(...rows.map(r=>r.median_ms));
      return <section key={kind}><b>{label}</b><div>{rows.map(row=>
        <div key={row.engine} aria-label={row.engine+' '+row.median_ms+' ms'} title={'p95 '+row.p95_ms+' ms · '+row.triangles+' triangles'}>
          <span><i style={{width:100*row.median_ms/max+'%'}}/></span>
          <strong>{row.median_ms.toFixed(3)}</strong>
        </div>)}</div></section>;
    })}
    <small>Each pair uses its own scale. Node {report.node} · {report.arch} · 100 measured runs after 20 warm-ups.</small>
  </figure>;
}
