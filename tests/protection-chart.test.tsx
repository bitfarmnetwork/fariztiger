import {test,expect,afterEach} from 'vitest';
import {render,screen,cleanup,fireEvent} from '@testing-library/react';
import {ProtectionChart} from '../apps/web/src/components/ProtectionChart';
import {priceAxis,smoothObservedPath,normalizedObservations,sessionCandles} from '../apps/web/src/lib/chart-geometry';
afterEach(cleanup);
const scenario={entry:100000000000n,guard:96500000000n,hedge:92500000000n,liquidation:90000000000n,shock:-700,side:'long'};
// Explicit mathematical observations only, never runtime market history.
const points=[{time:1800000001,price:100000000000n},{time:1800000005,price:100001000000n},{time:1800000011,price:99999000000n},{time:1800000022,price:100002000000n}];
test('no observations or explicit scenario produces an honest empty chart',()=>{
 const {container}=render(<ProtectionChart points={[]} entry={null} guard={null} hedge={null} liquidation={null} shock={-700} side="long"/>);
 expect(screen.getByText('Waiting for a verified observation')).toBeTruthy();expect(container.querySelector('svg')).toBeNull();
});
test('scenario alone creates a distinct forecast zone, not invented market history',()=>{
 const {container}=render(<ProtectionChart {...scenario} points={[]}/>);
 expect(screen.getByText('-7.0%')).toBeTruthy();expect(screen.getByText('PROTECTED FLOOR PRICE')).toBeTruthy();
 expect(screen.getByText('0 real session ticks · hover to inspect')).toBeTruthy();expect(container.querySelectorAll('circle')).toHaveLength(1);
 expect(screen.queryByTestId('observed-curve')).toBeNull();expect(screen.getByTestId('forecast-zone').getAttribute('x')).toBe('680');expect(screen.getByTestId('shock-projection')).toBeTruthy();
});
test('real curve is smooth and separate from shock; candlestick toggle uses only observed OHLC',()=>{
 render(<ProtectionChart {...scenario} points={points}/>);
 expect(screen.getByTestId('observed-curve').getAttribute('d')).toContain(' C');
 expect(screen.queryAllByTestId('observed-candle')).toHaveLength(0);
 fireEvent.click(screen.getByRole('button',{name:'Candlestick'}));expect(screen.queryByTestId('observed-curve')).toBeNull();expect(screen.getAllByTestId('observed-candle')).toHaveLength(1);
 expect(screen.getByTestId('shock-projection')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Curve'}));expect(screen.getByTestId('observed-curve')).toBeTruthy();
});
test('market autoscale preserves genuine tiny changes despite a large independent scenario',()=>{
 const axis=priceAxis(points.map(p=>p.price));expect(Math.abs(axis.y(points[1].price)-axis.y(points[2].price))).toBeGreaterThan(10);
 const {rerender}=render(<ProtectionChart {...scenario} points={points}/>);const path=screen.getByTestId('observed-curve').getAttribute('d');
 rerender(<ProtectionChart {...scenario} shock={-1500} points={points}/>);expect(screen.getByTestId('observed-curve').getAttribute('d')).toBe(path);expect(screen.getByText('-15.0%')).toBeTruthy();
});
test('observation normalization rejects zero prices and duplicate/reversed times; OHLC does not fabricate missing ticks',()=>{
 const cleaned=normalizedObservations([...points].reverse().concat(points[0],{time:0,price:9n},{time:4,price:0n}));expect(cleaned).toEqual(points);
 expect(sessionCandles([points[0]])).toEqual([]);const [candle]=sessionCandles(points);expect(candle).toMatchObject({open:100000000000n,close:99999000000n,high:100001000000n,low:99999000000n,count:3});
});
test('monotone Bezier interpolation cannot create price-like extrema between screen endpoints',()=>{
 const input=[{x:0,y:10},{x:10,y:30},{x:20,y:20},{x:30,y:20},{x:40,y:200}];
 const path=smoothObservedPath(input);const cubics=[...path.matchAll(/C([\d.e+-]+),([\d.e+-]+) ([\d.e+-]+),([\d.e+-]+) ([\d.e+-]+),([\d.e+-]+)/g)];expect(cubics).toHaveLength(4);
 cubics.forEach((m,i)=>{for(let j=0;j<=100;j++){const t=j/100,u=1-t,value=u*u*u*input[i].y+3*u*u*t*Number(m[2])+3*u*t*t*Number(m[4])+t*t*t*Number(m[6]);expect(value).toBeGreaterThanOrEqual(Math.min(input[i].y,input[i+1].y)-1e-9);expect(value).toBeLessThanOrEqual(Math.max(input[i].y,input[i+1].y)+1e-9);}});
});
