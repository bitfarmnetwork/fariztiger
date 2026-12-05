"use client";
import {TokenIcon} from "./TokenIcon";
import {useEffect,useState} from 'react';
import {address,type Instruction,type TransactionSigner} from '@solana/kit';
import type {AppClient} from '../../app/providers';
import {binaryTerms} from '../lib/binary';
import {buildBinaryOpen,buildBinarySettle,buildEmergencyClose,estimateNativeCosts,sendVerified} from '../lib/transactions';
interface Props{client:AppClient;signer?:TransactionSigner;disabled:boolean;positions:Array<{positionId:bigint}>;onChange:()=>Promise<void>;event:boolean;side:'yes'|'no'}
type Account={status:number;expiryTimestamp:string;collateralLamports:string;targetPrice:string;side:number};
export function ProtocolActions({client,signer,disabled,positions,onChange,event,side}:Props){
 const [target,setTarget]=useState(''),[stake,setStake]=useState(''),[expiry,setExpiry]=useState(''),[id,setId]=useState(''),[positionId,setPositionId]=useState('');
 const [now,setNow]=useState(()=>Math.floor(Date.now()/1000));
 useEffect(()=>{const timer=setInterval(()=>setNow(Math.floor(Date.now()/1000)),1000);return()=>clearInterval(timer);},[]);
 const [ack,setAck]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[signature,setSignature]=useState(''),[oracle,setOracle]=useState('Checking Devnet settlement oracle…'),[account,setAccount]=useState<Account|null>(null);
 const [prepared,setPrepared]=useState<{ix:Instruction;fee:bigint;rent:bigint;action:string;oracleAddress?:string}|null>(null);
 const clear=()=>{setPrepared(null);setAck(false);};
 useEffect(()=>{clear();},[target,stake,expiry,id,side,signer?.address,positionId]);
 useEffect(()=>{let active=true;async function read(){try{const r=await fetch('/api/binary',{cache:'no-store'});const d=await r.json();if(active)setOracle(d.status);}catch{if(active)setOracle('DEVNET_ORACLE_UNAVAILABLE');}}void read();const t=setInterval(()=>void read(),15000);return()=>{active=false;clearInterval(t);};},[]);
 async function readAccount(){if(!signer||!/^\d+$/.test(id))throw new Error('Connect wallet and enter binary ID');const r=await fetch(`/api/binary?owner=${signer.address}&id=${id}`,{cache:'no-store'});const d=await r.json();if(!r.ok)throw new Error(d.error);setAccount(d.account);return d.account as Account|null;}
 async function review(action:string){if(!signer||disabled)return;setBusy(true);setMessage('');setSignature('');setPrepared(null);try{
  let ix:Instruction,rent:false|bigint=false,oracleAddress:string|undefined;
  if(action==='close'){
   if(!positions.some(p=>p.positionId.toString()===positionId))throw new Error('Select your risk record');
   ix=await buildEmergencyClose(signer,BigInt(positionId));
  }else if(action==='open'){
   if(!ack)throw new Error('Acknowledge stake loss and oracle lock risk');
   if(await readAccount())throw new Error('Binary ID already exists; use a new owner-scoped ID');
   ix=await buildBinaryOpen(signer,{binaryId:BigInt(id),side,...binaryTerms(target,stake,expiry)});rent=133n;
  }else{
   const a=await readAccount();if(!a||a.status!==0)throw new Error('No open binary hedge at this owner/ID');
   if(BigInt(a.expiryTimestamp)>BigInt(Math.floor(Date.now()/1000)))throw new Error('EXPIRY_NOT_REACHED — settlement refused');
   const r=await fetch('/api/binary',{cache:'no-store'}),d=await r.json();setOracle(d.status);
   if(!r.ok||d.status!=='FRESH'||d.network!=='devnet')throw new Error(d.status??'DEVNET_ORACLE_UNAVAILABLE');
   oracleAddress=d.oracle.address;ix=await buildBinarySettle(signer,BigInt(id),address(oracleAddress!));
  }
  const costs=await estimateNativeCosts(client,ix,signer,rent);setPrepared({ix,...costs,action,oracleAddress});setMessage('Review estimated native costs, then confirm. Simulation runs before the wallet prompt.');
 }catch(e){setMessage(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
 async function confirm(){if(!prepared||!signer||disabled)return;setBusy(true);try{
  if(prepared.action==='open')binaryTerms(target,stake,expiry);
  if(prepared.action==='settle'){const d=await(await fetch('/api/binary',{cache:'no-store'})).json();if(d.status!=='FRESH'||d.oracle?.address!==prepared.oracleAddress)throw new Error('Oracle changed or stale; review settlement again');}
  await sendVerified(client,prepared.ix,signer,(stage,sig)=>{setMessage(stage);if(sig)setSignature(sig);});setMessage('Confirmed on Devnet');setPrepared(null);setAck(false);await onChange();if(prepared.action!=='close')await readAccount();
 }catch(e){setMessage(e instanceof Error?e.message:String(e));setPrepared(null);}finally{setBusy(false);}}
 return <section className="protocol-actions">
 {event&&<><span className="eyebrow">FUNDED SOL EVENT · PROTOCOL v1.0.1</span><div className="funded-token-heading"><TokenIcon token="SOL" size={26}/><h3>Stake {side==='yes'?'Yes':'No'}</h3></div>
 <p className="footnote">SOL/USD at settlement: Yes wins at or above the target; No wins below it. This uses the price available when you settle after expiry, not the historical expiry price.</p>
 <label>Target SOL/USD ($)<input disabled={busy} inputMode="decimal" value={target} onChange={e=>setTarget(e.target.value)} placeholder="Enter target"/></label>
 <label>Stake (SOL)<input disabled={busy} inputMode="decimal" value={stake} onChange={e=>setStake(e.target.value)} placeholder="SOL transferred to escrow"/></label>
 <label>Expiry (your local time)<input disabled={busy} type="datetime-local" value={expiry} onChange={e=>setExpiry(e.target.value)}/></label>
 <label>Owner-scoped binary ID<input disabled={busy} inputMode="numeric" value={id} onChange={e=>{setId(e.target.value);setAccount(null);}} placeholder="Unused u64 ID for opening"/></label>
 <p className="footnote">Winning returns your stake only, with no extra profit. Losing forfeits the entire stake to the mandate. Network fees and account rent are additional; binary rent is not reclaimed by settlement. No early withdrawal: failed settlement leaves stake locked until a valid oracle is available.</p>
 <label className="ack"><input disabled={busy} type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/>I accept full stake loss, fees, rent and indefinite oracle-lock risk.</label>
 <button disabled={disabled||!signer||busy||!ack} onClick={()=>void review('open')}>Review Buy {side==='yes'?'Yes':'No'}</button>
 <p className="badge">SETTLEMENT · {oracle}</p>
 <p className="footnote">Devnet Full PriceUpdateV2 only · pinned SOL feed · age ≤ 3600s · confidence ≤ 100bps. Halt does not block open or settlement.</p>
 <button disabled={disabled||!signer||busy} onClick={()=>{setBusy(true);void readAccount().then(a=>setMessage(a?'On-chain hedge loaded':'No hedge at this ID')).catch(e=>setMessage(String(e))).finally(()=>setBusy(false));}}>Read hedge by ID</button>
 {account&&<p className="footnote">Status: {['Open','Settled won','Settled lost'][account.status]??'Unknown'} · stake {account.collateralLamports} lamports · target {account.targetPrice} ×10⁻⁹ USD · expiry {new Date(Number(account.expiryTimestamp)*1000).toLocaleString()}</p>}
 <button disabled={disabled||!signer||busy||oracle!=='FRESH'||!account||account.status!==0||Number(account.expiryTimestamp)>now} onClick={()=>void review('settle')}>Review settlement</button>
 </>}
 <div className="emergency"><span className="eyebrow">OWNER EMERGENCY CLOSE · NO ORACLE</span><label>Risk record<select disabled={busy} value={positionId} onChange={e=>setPositionId(e.target.value)}><option value="">Select your position</option>{positions.map(p=><option key={p.positionId.toString()} value={p.positionId.toString()}>Position #{p.positionId.toString()}</option>)}</select></label>
 <button disabled={disabled||!signer||busy||positionId===''} onClick={()=>void review('close')}>Close Position Now</button><p className="footnote">Works while paused, revoked or STALE_ORACLE_REFUSED. Closes only your program risk record and reclaims account rent; it does not exit an external perpetual trade.</p></div>
 {event&&<p className="footnote">Maximum stake loss: {stake||'—'} SOL, plus the estimated network fees and unreclaimed rent. Liquidation: N/A. Settlement slippage: N/A; oracle outcome only.</p>}
 {prepared&&<div role="status"><p>Estimated network fee: {prepared.fee.toString()} lamports · new rent: {prepared.rent.toString()} lamports. {prepared.action==='open'?`Additional escrow stake: ${stake} SOL.`:''}</p><button disabled={busy||disabled} onClick={()=>void confirm()}>Confirm {prepared.action} in wallet</button><button disabled={busy} onClick={clear}>Cancel</button></div>}
 {message&&<p role="status" className="footnote">{message}</p>}{signature&&<a target="_blank" rel="noreferrer" href={`https://solscan.io/tx/${signature}?cluster=devnet`}>View submitted Devnet transaction ↗</a>}
 </section>;
}
