import {useId} from 'react';
import {TOKEN_SVGS,type TokenSymbol} from '../lib/token-vectors';
export function TokenIcon({token,size=32}:{token:TokenSymbol;size?:number}){
 const uniqueId=useId().replaceAll(':','');
 // Unique gradient IDs keep repeated inline Solana icons independent.
 const markup=TOKEN_SVGS[token].replaceAll('sol-brand-gradient',`sol-${uniqueId}`);
 return <span className="token-icon" role="img" aria-label={`${token} token`} data-source={`/tokens/${token.toLowerCase()}.svg`} style={{width:size,height:size}} dangerouslySetInnerHTML={{__html:markup}}/>;
}
