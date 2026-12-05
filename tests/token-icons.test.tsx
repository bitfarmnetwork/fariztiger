import {test,expect,afterEach} from 'vitest';
import {render,cleanup,screen} from '@testing-library/react';
import {TokenIcon} from '../apps/web/src/components/TokenIcon';
import {TOKEN_SVGS,type TokenSymbol} from '../apps/web/src/lib/token-vectors';
afterEach(cleanup);
test('all token marks render accessible inline vectors, not letter boxes or network-dependent images',()=>{
 const {container}=render(<>{(['SOL','BTC','ETH','USDC'] as Array<TokenSymbol>).map(token=><TokenIcon key={token} token={token}/>)}</>);
 for(const token of ['SOL','BTC','ETH','USDC'])expect(screen.getByRole('img',{name:`${token} token`})).toBeTruthy();
 expect(container.querySelectorAll('svg')).toHaveLength(4);expect(container.querySelectorAll('img')).toHaveLength(0);expect(container.querySelectorAll('svg text')).toHaveLength(0);
 for(const markup of Object.values(TOKEN_SVGS))expect(markup).not.toMatch(/<script|foreignObject|onload=|<image/i);
});
test('repeated Solana icons use distinct gradients and correct local references',()=>{
 const {container}=render(<><TokenIcon token="SOL"/><TokenIcon token="SOL"/></>);const gradients=[...container.querySelectorAll('linearGradient')];expect(gradients).toHaveLength(2);expect(gradients[0].id).not.toBe(gradients[1].id);expect(gradients[0].querySelectorAll('stop')).toHaveLength(3);
 expect(container.querySelector('path')?.getAttribute('fill')).toBe(`url(#${gradients[0].id})`);
});
