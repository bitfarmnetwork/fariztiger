import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Providers } from "../apps/web/app/providers";
import { Terminal } from "../apps/web/src/components/Terminal";
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/state"))
        return Response.json(
          {
            mandate: null,
            error: "Setup required: NEXT_PUBLIC_SOLANA_RPC_URL",
          },
          { status: 503 },
        );
      if (url.includes("/api/receipts"))
        return Response.json({
          status: "PENDING_DEVNET_RECEIPT",
          proofs: [],
          reason: "Receipt file not supplied",
        });
      return Response.json(
        {
          feeds: [],
          policy: null,
          status: "STALE_ORACLE_REFUSED",
          error: "Hermes unavailable",
        },
        { status: 503 },
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function mount() {
  render(
    <Providers>
      <Terminal />
    </Providers>,
  );
}
test("unknown oracle and disconnected owner cannot expose an enabled execution control", async () => {
  mount();
  await waitFor(() =>
    expect(
      screen.getByText("Setup required: NEXT_PUBLIC_SOLANA_RPC_URL"),
    ).toBeTruthy(),
  );
  expect(
    (
      screen.getByRole("button", {
        name: "Close Position Now",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      screen.getByRole("button", {
        name: /Record Long Guard/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (screen.getByRole("button", { name: /Global Halt/ }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});
test("ticket recalculates an explicit scenario and re-arms acknowledgement after side change", async () => {
  mount();
  fireEvent.change(screen.getByLabelText(/Hypothetical entry price/), {
    target: { value: "100" },
  });
  fireEvent.change(screen.getByLabelText(/Collateral/), {
    target: { value: "100" },
  });
  expect(screen.getAllByText("$103.00").length).toBeGreaterThan(0);
  const acknowledgement = screen.getByRole("checkbox") as HTMLInputElement;
  fireEvent.click(acknowledgement);
  expect(acknowledgement.checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /Short Perp/ }));
  await waitFor(() => expect(acknowledgement.checked).toBe(false));
  expect(screen.getAllByText("$120.00")[0]).toBeTruthy();
});
test("binary ticket computes full premium exposure while wallet is disconnected", () => {
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Event hedge" }));
  fireEvent.change(screen.getByLabelText(/Hypothetical premium/), {
    target: { value: "0.4" },
  });
  fireEvent.change(screen.getByLabelText(/Number of contracts/), {
    target: { value: "10" },
  });
  expect(screen.getAllByText("$4.002000").length).toBeGreaterThan(0);
  expect(
    (
      screen.getByRole("button", {
        name: /Review Buy No/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});
test("one-click replay uses the real receipts endpoint and honestly renders pending", async () => {
  mount();
  fireEvent.click(
    screen.getByRole("button", { name: /Verified Devnet Replay/ }),
  );
  await waitFor(() =>
    expect(screen.getByText("PENDING_DEVNET_RECEIPT")).toBeTruthy(),
  );
  expect(screen.getByText("READ-ONLY REPLAY")).toBeTruthy();
  expect(
    vi
      .mocked(fetch)
      .mock.calls.some(([url]) => String(url) === "/api/receipts"),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /Exit replay/ }));
  expect(screen.queryByText("READ-ONLY REPLAY")).toBeNull();
});

test("replay displays all 26 genuine signatures, including expected refusals, without enabling wallet actions", async () => {
  const supplied = await import("../apps/web/public/devnet-receipts.json");
  const { receiptCandidates } = await import("../apps/web/src/lib/receipts");
  const history = receiptCandidates(
    supplied.default,
    supplied.default.programId,
  );
  const previous = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/devnet-receipts.json")
      return Response.json(supplied.default);
    if (String(input) === "/api/receipts")
      return Response.json({
        status: "RECEIPTS_LOADED_RECHECK_PENDING",
        proofCount: 26,
        verifiedCount: 0,
        sourceGeneratedAtUtc: history.generatedAtUtc,
        proofs: history.proofs.map((proof) => ({
          ...proof,
          verified: false,
          observed: "RPC unavailable",
        })),
      });
    return previous(input, init);
  });
  mount();
  fireEvent.click(
    screen.getByRole("button", { name: /Verified Devnet Replay/ }),
  );
  await waitFor(() =>
    expect(screen.getByText("RECEIPTS_LOADED_RECHECK_PENDING")).toBeTruthy(),
  );
  const links = screen
    .getAllByRole("link")
    .filter((link) =>
      link.getAttribute("href")?.startsWith("https://solscan.io/tx/"),
    );
  expect(links).toHaveLength(26);
  for (const proof of history.proofs)
    expect(
      links.some(
        (link) =>
          link.getAttribute("href") ===
          `https://solscan.io/tx/${proof.signature}?cluster=devnet`,
      ),
    ).toBe(true);
  expect(
    screen.getAllByText(/supplied result error:StaleOracleRefused/)[0],
  ).toBeTruthy();
  expect(
    (
      screen.getByRole("button", {
        name: /Record Long Guard/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});

test("clay theme toggle changes surfaces without changing safety controls", () => {
  const { container } = render(
    <Providers>
      <Terminal />
    </Providers>,
  );
  expect(container.querySelector('[data-theme="twilight"]')).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Toggle clay theme" }));
  expect(container.querySelector('[data-theme="studio"]')).toBeTruthy();
  expect(
    (
      screen.getByRole("button", {
        name: "Close Position Now",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});


test("first render has explicit populated model assumptions without impersonating a live feed", () => {
  mount();
  expect((screen.getByLabelText(/Collateral/) as HTMLInputElement).value).toBe('1000');
  expect((screen.getByRole('spinbutton', {name: 'Model leverage'}) as HTMLInputElement).value).toBe('5');
  expect((screen.getByLabelText(/Stop-Loss Distance/) as HTMLInputElement).value).toBe('350');
  expect(screen.getAllByText('$1,030.00').length).toBeGreaterThan(0);
  expect(screen.getAllByText('-$350.00')[0]).toBeTruthy();
  expect(screen.getByText('+$315.00')).toBeTruthy();
  expect(screen.getByText('Default $100 scenario anchor · not a market price')).toBeTruthy();
  expect(screen.queryByText('Waiting for a real anchor')).toBeNull();
  expect(screen.queryByText('LIQUIDATED')).toBeNull();
  expect((screen.getByRole('button', {name: /Record Long Guard/}) as HTMLButtonElement).disabled).toBe(true);
});

test("ticket groups its four core inputs into two columns and puts detailed costs after the action", () => {
  const {container}=render(<Providers><Terminal/></Providers>);
  const grid=container.querySelector('.ticket-input-grid')!;
  expect(grid.querySelectorAll('input')).toHaveLength(4);
  const ticket=container.querySelector('.ticket')!;
  const submit=ticket.querySelector('.submit')!;
  const details=ticket.querySelector('.ticket-details') as HTMLDetailsElement;
  expect(details.open).toBe(false);
  expect(Boolean(submit.compareDocumentPosition(details)&Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  expect(details.querySelector('dl')).toBeTruthy();
});
