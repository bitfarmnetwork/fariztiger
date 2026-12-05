"use client";
import {useId,useState} from 'react';
import {money,PRICE_SCALE} from '../risk';
import {normalizedObservations,priceAxis,smoothObservedPath,sessionCandles,type Observation} from '../lib/chart-geometry';
export function ProtectionChart({points:input,entry,guard,liquidation,hedge,shock,side}:{points:Array<Observation>;entry:bigint|null;guard:bigint|null;liquidation:bigint|null;hedge:bigint|null;shock:number;side:string}){
 const [view,setView]=useState<'curve'|'candles'>('curve'),[hover,setHover]=useState<number|null>(null);
 const id=useId().replaceAll(':','');
 const points=normalizedObservations(input),projected=entry!==null?entry*(10000n+BigInt(shock))/10000n:null;
 const scenarioValues=[entry,guard,liquidation,hedge,projected].filter((p):p is bigint=>p!==null&&p>=0n);
 if(!points.length&&!scenarioValues.length)return <div className="protection-empty"><span className="orb-mark">◎</span><h3>Waiting for a verified observation</h3><p>No seeded candles. No synthetic market history.</p><span className="badge">PYTH · ON-CHAIN</span></div>;
 // Independent panes are deliberate: including a ±15% scenario in the real tick scale
 // flattens tiny genuine market changes. Neither series is spliced into the other.
 const marketAxis=priceAxis(points.length?points.map(p=>p.price):[entry??1n]);
 const scenarioAxis=priceAxis(scenarioValues.length?scenarioValues:[points.at(-1)!.price]);
 const first=points[0]?.time??0,last=points.at(-1)?.time??first;
 const x=(time:number)=>points.length===1?650:120+(time-first)/Math.max(1,last-first)*530;
 const mapped=points.map(p=>({x:x(p.time),y:marketAxis.y(p.price)})),path=smoothObservedPath(mapped);
 const candles=sessionCandles(points);
 const levels=[{value:entry,label:'ENTRY',color:'#c5b9ff'},{value:guard,label:side==='long'?'PROTECTED FLOOR PRICE':'PROTECTED CEILING PRICE',color:'#66e5b5'},{value:liquidation,label:'LIQUIDATION',color:'#ff8299'},{value:hedge,label:'AUTO-HEDGE TRIGGER',color:'#66d9f2'}].filter((p):p is {value:bigint;label:string;color:string}=>p.value!==null);
 const labels=levels.map(p=>({...p,actualY:scenarioAxis.y(p.value),labelY:scenarioAxis.y(p.value)})).sort((a,b)=>a.actualY-b.actualY);
 labels.forEach((p,i)=>{p.labelY=Math.max(46,p.actualY,i?labels[i-1].labelY+64:46);});
 if(labels.length&&labels.at(-1)!.labelY>302){labels.at(-1)!.labelY=302;for(let i=labels.length-2;i>=0;i--)labels[i].labelY=Math.min(labels[i].labelY,labels[i+1].labelY-64);}
 const hovered=hover!==null?points[hover]:null;
 return <div className="protection-plot refined-chart" onPointerLeave={()=>setHover(null)}>
 <div className="chart-toolbar"><div><span className="eyebrow">OBSERVED SESSION</span><p>{hovered?`${money(hovered.price,PRICE_SCALE,4)} · ${new Date(hovered.time*1000).toISOString().slice(11,19)} UTC`:`${points.length} observed ticks · ${view==='curve'?'interpolated curve':'20s OHLC buckets'}`}</p></div><div className="chart-view-toggle" role="group" aria-label="Chart view"><button aria-pressed={view==='curve'} onClick={()=>setView('curve')}>Curve</button><button aria-pressed={view==='candles'} onClick={()=>setView('candles')}>Candlestick</button></div></div>
 <div className="chart-pane-labels"><span>REAL PRICE · AUTO-SCALED</span><span>SHOCK · SIMULATION</span></div>
 <div className="chart-canvas">
 <svg viewBox="0 0 1000 350" preserveAspectRatio="none" role="img" aria-label="Real Pyth session observations and explicitly simulated protection levels" onPointerMove={event=>{
 const rect=event.currentTarget.getBoundingClientRect(),pixel=(event.clientX-rect.left)/rect.width*1000;
 if(pixel>672||!points.length){setHover(null);return;}
 let nearest=0;for(let i=1;i<points.length;i++)if(Math.abs(x(points[i].time)-pixel)<Math.abs(x(points[nearest].time)-pixel))nearest=i;setHover(nearest);
 }}>
 <defs><linearGradient id={`${id}fill`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#a694ff" stopOpacity=".28"/><stop offset="1" stopColor="#a694ff" stopOpacity="0"/></linearGradient><linearGradient id={`${id}shock`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#efb774" stopOpacity=".11"/><stop offset="1" stopColor="#efb774" stopOpacity=".025"/></linearGradient><linearGradient id={`${id}band`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#66e5b5" stopOpacity=".2"/><stop offset="1" stopColor="#66e5b5" stopOpacity=".025"/></linearGradient><clipPath id={`${id}clip`}><rect x="114" y="35" width="554" height="285" rx="8"/></clipPath></defs>
 <rect data-testid="forecast-zone" x="680" y="32" width="170" height="288" rx="14" fill={`url(#${id}shock)`}/>
 <line x1="680" x2="680" y1="32" y2="320" stroke="#e6bc83" strokeDasharray="3 7" opacity=".5"/>
 {marketAxis.ticks.map((tick,i)=><g key={i}><line x1="114" x2="666" y1={marketAxis.y(tick)} y2={marketAxis.y(tick)} stroke="currentColor" opacity=".075"/></g>)}
 <g clipPath={`url(#${id}clip)`}>
 {view==='curve'&&points.length>1&&<><path data-testid="observed-fill" d={`${path} L650,320 L120,320 Z`} fill={`url(#${id}fill)`}/><path data-testid="observed-curve" d={path} fill="none" stroke="#bca9ff" strokeWidth="2.4" strokeLinecap="round" vectorEffect="non-scaling-stroke"/></>}
 {view==='candles'&&candles.map(c=><g data-testid="observed-candle" key={c.bucket} stroke={c.close>=c.open?'#65e1ba':'#ff879c'} fill={c.close>=c.open?'#65e1ba':'#ff879c'}><line x1={x(c.time)} x2={x(c.time)} y1={marketAxis.y(c.high)} y2={marketAxis.y(c.low)} strokeWidth="1.5"/><rect x={x(c.time)-4} y={Math.min(marketAxis.y(c.open),marketAxis.y(c.close))} width="8" height={Math.max(1.5,Math.abs(marketAxis.y(c.close)-marketAxis.y(c.open)))}/></g>)}
 {view==='curve'&&points.length===1&&<circle cx={x(points[0].time)} cy={marketAxis.y(points[0].price)} r="4" fill="#bca9ff"/>}
 {hovered&&<g><line x1={x(hovered.time)} x2={x(hovered.time)} y1="36" y2="320" stroke="currentColor" strokeDasharray="3 6" opacity=".4"/><circle cx={x(hovered.time)} cy={marketAxis.y(hovered.price)} r="4" fill="var(--ink)"/></g>}
 </g>
 {entry!==null&&guard!==null&&<rect x="684" y={Math.min(scenarioAxis.y(entry),scenarioAxis.y(guard))} width="162" height={Math.max(2,Math.abs(scenarioAxis.y(entry)-scenarioAxis.y(guard)))} rx="8" fill={`url(#${id}band)`}/>}
 {labels.map(level=><line key={level.label} x1="686" x2="850" y1={level.actualY} y2={level.actualY} stroke={level.color} strokeDasharray="4 5" opacity=".7"/>)}
 {entry!==null&&projected!==null&&<g><path data-testid="shock-projection" d={`M694,${scenarioAxis.y(entry)} C740,${scenarioAxis.y(entry)} 784,${scenarioAxis.y(projected)} 836,${scenarioAxis.y(projected)}`} fill="none" stroke="#f4c68f" strokeDasharray="5 6" strokeWidth="2" vectorEffect="non-scaling-stroke"/><circle cx="836" cy={scenarioAxis.y(projected)} r="4" fill="#f4c68f"/></g>}
 </svg>
 <div className="market-axis-labels" aria-label="Observed price axis">{marketAxis.ticks.map((tick,i)=><span key={i} style={{top:`${marketAxis.y(tick)/350*100}%`}}>{money(tick,PRICE_SCALE,3)}</span>)}</div>
 <div className="scenario-axis-labels">{labels.map(level=><span key={level.label} style={{top:`${level.labelY/350*100}%`,borderColor:level.color}}><b style={{color:level.color}}>{level.label==='PROTECTED FLOOR PRICE'?'Protected floor':level.label==='PROTECTED CEILING PRICE'?'Protected ceiling':level.label==='AUTO-HEDGE TRIGGER'?'Auto-Hedge Trigger':level.label==='LIQUIDATION'?'Liquidation':'Entry'}</b><strong>{money(level.value,PRICE_SCALE)}</strong></span>)}</div>
 {(!points.length||points.length===1||(view==='candles'&&!candles.length))&&<div className="chart-collection-note">{!points.length?'Waiting for real session ticks':points.length===1?'Collecting observations · no invented history':'Collecting 20-second OHLC buckets'}</div>}
 </div>
 <div className="observed-range"><span>Observed range: {money(marketAxis.ticks[0],PRICE_SCALE,3)} – {money(marketAxis.ticks.at(-1)!,PRICE_SCALE,3)}</span><span>{points.length?new Date(first*1000).toISOString().slice(11,19)+' – '+new Date(last*1000).toISOString().slice(11,19)+' UTC':'Waiting for session timestamps'}</span></div>
 <div className="projection-summary"><span>Simulated Shock Projection <b>{(shock/100).toFixed(1)}%</b></span><strong>{projected!==null?money(projected,PRICE_SCALE):'Enter a scenario anchor'}</strong></div>
 <div className="chart-level-key">{levels.map(level=><span key={level.label} style={{borderColor:level.color}}><i style={{background:level.color}}/>{level.label}<b>{money(level.value,PRICE_SCALE)}</b><small>SIM</small></span>)}</div>
 <div className="chart-axis"><span>{points.length} real session ticks · {view==='curve'?'hover to inspect':'20s observed OHLC'}</span><span>80% observed / 20% scenario · independent Y scales</span></div>
 <p className="chart-scale-note">Separate scales preserve real price detail. No price continuity across the divider. {side==='long'?'Protected floor':'Protected ceiling'} and liquidation are hypothetical levels, not guaranteed fills.</p>
 </div>;
}
