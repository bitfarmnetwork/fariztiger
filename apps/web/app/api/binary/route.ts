import {address,createSolanaRpc,isAddress} from '@solana/kit';
import {json,rpcUrl,wire} from '../../../src/lib/server';
import {decodePythAccount,PRICE_ACCOUNTS} from '../../../src/lib/pyth-accounts';
import {binaryOracleStatus} from '../../../src/lib/binary';
import {findBinaryHedgePda} from '../../../../../packages/sdk/lib/pdas';
import {getBinaryHedgeDecoder,BINARY_HEDGE_DISCRIMINATOR} from '../../../../../packages/sdk/lib/generated/accounts/binaryHedge';
import {AEGIS_GUARD_PROGRAM_ADDRESS} from '../../../../../packages/sdk/lib/config/addresses';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{
 const rpc=createSolanaRpc(await rpcUrl()),url=new URL(request.url),owner=url.searchParams.get('owner'),id=url.searchParams.get('id');
 if(owner&&id){
  if(!/^\d{1,20}$/.test(id))throw new Error('Invalid binary ID');
  const [pda]=await findBinaryHedgePda(address(owner),BigInt(id));
  const info=await rpc.getAccountInfo(pda,{encoding:'base64',commitment:'confirmed'}).send({abortSignal:AbortSignal.timeout(8000)});
  if(!info.value)return json({address:pda,account:null});
  const bytes=new Uint8Array(Buffer.from(info.value.data[0],'base64'));
  if(info.value.owner!==AEGIS_GUARD_PROGRAM_ADDRESS||!BINARY_HEDGE_DISCRIMINATOR.every((b,i)=>bytes[i]===b))throw new Error('Binary account identity mismatch');
  const account=getBinaryHedgeDecoder().decode(bytes);if(account.owner!==owner||account.binaryId!==BigInt(id))throw new Error('Owner/ID mismatch');
  return json(wire({address:pda,account}));
 }
 const feed=PRICE_ACCOUNTS[0].id;
 // The seed below was independently discovered on Devnet (see verification/v101/binary-oracle.json).
 // Validate on Devnet every time; never infer cross-cluster validity from its key.
 // Bounded getMultipleAccounts avoids unbounded receiver scans exhausting server memory.
 const keys=(process.env.DEVNET_PYTH_SOL_ACCOUNTS??'7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE').split(',').map(k=>k.trim());
 if(keys.length>16||keys.some(k=>!isAddress(k)))throw new Error('Invalid Devnet oracle candidate configuration (max 16)');
 const infos=await rpc.getMultipleAccounts(keys.map(address),{encoding:'base64',commitment:'confirmed'}).send({abortSignal:AbortSignal.timeout(8000)});
 const candidates=infos.value.flatMap((info,index)=>{try{if(!info||info.executable)return [];const decoded=decodePythAccount(new Uint8Array(Buffer.from(info.data[0],'base64')),info.owner,feed);return [{address:keys[index],...decoded,status:binaryOracleStatus(decoded)}];}catch{return [];}}).sort((a,b)=>b.publishTime-a.publishTime);
 const oracle=candidates.find(c=>c.status==='FRESH')??candidates[0]??null;
 return json({network:'devnet',status:oracle?.status??'DEVNET_ORACLE_UNAVAILABLE',oracle,checkedAt:Math.floor(Date.now()/1000)});
 }catch(e){return json({status:'DEVNET_ORACLE_UNAVAILABLE',error:e instanceof Error?e.message:String(e)},503);}}
