export interface Observation{time:number;price:bigint}
export interface PlotPoint{x:number;y:number}
export function normalizedObservations(input:Array<Observation>):Array<Observation>{
 const byTime=new Map<number,Observation>();
 for(const point of input)if(Number.isSafeInteger(point.time)&&point.time>0&&point.price>0n)byTime.set(point.time,point);
 return [...byTime.values()].sort((a,b)=>a.time-b.time).slice(-120);
}
export function priceAxis(values:Array<bigint>,top=44,bottom=310){
 const low=values.reduce((a,b)=>a<b?a:b),high=values.reduce((a,b)=>a>b?a:b);
 const pad=(high-low)/5n||high/5000n||1n,min=low-pad,max=high+pad,range=max-min;
 // Fixed-point values remain bigint. Only the final dimensionless pixel ratio becomes a float.
 const y=(price:bigint)=>top+Number((max-price)*1000000n/range)/1000000*(bottom-top);
 return {min,max,y,ticks:Array.from({length:5},(_,i)=>min+range*BigInt(i)/4n)};
}
/** Monotone cubic Hermite: passes through actual observations and cannot invent local extrema. */
export function smoothObservedPath(points:Array<PlotPoint>):string{
 if(!points.length)return '';
 if(points.length===1)return `M${points[0].x},${points[0].y}`;
 const secants=points.slice(1).map((p,i)=>(p.y-points[i].y)/(p.x-points[i].x));
 const slopes=points.map((_,i)=>i===0?secants[0]:i===points.length-1?secants.at(-1)!:secants[i-1]*secants[i]<=0?0:(secants[i-1]+secants[i])/2);
 for(let i=0;i<secants.length;i++){
  if(secants[i]===0){slopes[i]=0;slopes[i+1]=0;continue;}
  const a=slopes[i]/secants[i],b=slopes[i+1]/secants[i],magnitude=Math.hypot(a,b);
  if(magnitude>3){slopes[i]=3*a/magnitude*secants[i];slopes[i+1]=3*b/magnitude*secants[i];}
 }
 let path=`M${points[0].x},${points[0].y}`;
 for(let i=0;i<points.length-1;i++){const p=points[i],q=points[i+1],dx=(q.x-p.x)/3;path+=` C${p.x+dx},${p.y+dx*slopes[i]} ${q.x-dx},${q.y-dx*slopes[i+1]} ${q.x},${q.y}`;}
 return path;
}
export function sessionCandles(points:Array<Observation>){
 // Fixed 20-second OHLC buckets from real ticks; no interpolation enters OHLC.
 const buckets=new Map<number,Array<Observation>>();
 for(const p of points){const bucket=Math.floor(p.time/20)*20;const values=buckets.get(bucket)??[];values.push(p);buckets.set(bucket,values);}
 return [...buckets.entries()].flatMap(([time,batch])=>batch.length<2?[]:[{time:batch[0].time,bucket:time,open:batch[0].price,close:batch.at(-1)!.price,high:batch.reduce((v,p)=>p.price>v?p.price:v,batch[0].price),low:batch.reduce((v,p)=>p.price<v?p.price:v,batch[0].price),count:batch.length}]);
}
