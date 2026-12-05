import {test,expect,vi,afterEach} from 'vitest';
import {render,screen,cleanup,fireEvent} from '@testing-library/react';
import {createNoopSigner,address} from '@solana/kit';
import {ProtocolActions} from '../apps/web/src/components/ProtocolActions';
import {client} from '../apps/web/app/providers';
const signer=createNoopSigner(address('HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E'));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
test('stale oracle does not block owner close or acknowledged binary open; settlement stays fail closed',()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({status:'STALE_ORACLE_REFUSED'})));
 render(<ProtocolActions client={client} signer={signer} disabled={false} positions={[{positionId:0n}]} event side="yes" onChange={async()=>{}}/>);
 fireEvent.change(screen.getByRole('combobox'),{target:{value:'0'}});
 expect((screen.getByRole('button',{name:'Close Position Now'}) as HTMLButtonElement).disabled).toBe(false);
 expect((screen.getByRole('button',{name:'Review Buy Yes'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(screen.getByRole('checkbox'));
 expect((screen.getByRole('button',{name:'Review Buy Yes'}) as HTMLButtonElement).disabled).toBe(false);
 expect((screen.getByRole('button',{name:'Review settlement'}) as HTMLButtonElement).disabled).toBe(true);
 expect(screen.getByText(/Winning returns your stake only/)).toBeTruthy();
});
test('replay disables owner actions even with signer and position',()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({status:'FRESH'})));
 render(<ProtocolActions client={client} signer={signer} disabled positions={[{positionId:0n}]} event side="no" onChange={async()=>{}}/>);
 fireEvent.change(screen.getByRole('combobox'),{target:{value:'0'}});fireEvent.click(screen.getByRole('checkbox'));
 for(const name of ['Close Position Now','Review Buy No','Read hedge by ID','Review settlement'])expect((screen.getByRole('button',{name}) as HTMLButtonElement).disabled).toBe(true);
});
