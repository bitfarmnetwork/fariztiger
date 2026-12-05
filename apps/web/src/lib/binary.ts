import caps from '../../../../governance/protocol-capabilities.json';
export function binaryTerms(target:string,stake:string,expiry:string,now=Math.floor(Date.now()/1000)){
 const parse=(v:string)=>{if(!/^\d+(\.\d{1,9})?$/.test(v))throw new Error('Use a positive decimal with at most 9 places');const [a,b='']=v.split('.');return BigInt(a)*1000000000n+BigInt(b.padEnd(9,'0'));};
 const targetPrice=parse(target),collateralLamports=parse(stake),expiryTimestamp=BigInt(Math.floor(new Date(expiry).getTime()/1000));
 if(targetPrice<=0n||collateralLamports<=0n||targetPrice>18446744073709551615n||collateralLamports>18446744073709551615n)throw new Error('Target / stake outside positive u64 range');
 const ttl=expiryTimestamp-BigInt(now);if(ttl<BigInt(caps.BINARY_MIN_TTL_SECONDS)||ttl>BigInt(caps.BINARY_MAX_TTL_SECONDS))throw new Error('Expiry must be 30 seconds to 30 days ahead');
 return {targetPrice,collateralLamports,expiryTimestamp};
}
export function binaryOracleStatus(feed:{price:string;conf:string;publishTime:number},now=Math.floor(Date.now()/1000)){
 const age=now-feed.publishTime;
 if(age<0||age>caps.BINARY_MAX_PRICE_AGE_SECONDS)return 'STALE_ORACLE_REFUSED';
 if(BigInt(feed.price)<=0n)return 'INVALID_ORACLE_PRICE';
 if(BigInt(feed.conf)*10000n/BigInt(feed.price)>BigInt(caps.BINARY_MAX_CONFIDENCE_BPS))return 'WIDE_CONFIDENCE_REFUSED';
 return 'FRESH';
}
