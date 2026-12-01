# M09 implementation notes: stream E (documentation)

Deviations from the [M09 runtime API contract](../m09-runtime-api.md) and decisions it left open.

## Scope

- Implementation note (E): per the stream E task, E did not edit the root `AGENTS.md`, the root
  `README.md`, `docs/roadmap/m09-protocol-and-rooms.md`, `packages/net/README.md` or
  `server/src/ToyArtEngine.Server/README.md` (§16.3 lists them; other owners update them). E wrote
  the docs against the contract while the code was written in parallel; the integrator should
  re-read `docs/multiplayer.md`, the `game.room` section of `packages/engine/README.md` and the
  template's `README.md`/`AGENTS.md` against the merged code.
- Implementation note (E): `docs/features.md` keeps no status column (status lives on the roadmap
  page); following M04-M08, E appended short "M09 ..." notes to the descriptions of the M09
  features where the shipped scope differs from or narrows the description (NET-01, NET-03, NET-04,
  NET-05, NET-06, NET-08, NET-10, NET-12, NET-15, NET-18, NET-20, NET-21, NET-30, QA-06, SEC-03,
  SEC-13, SRV-04, SRV-05, SRV-17, SRV-27, SRV-29, SRV-34, DEV-22) and rewrote DEV-08's "network
  stats come with their features" into the M09 network rows. NET-13, NET-14, SRV-06, SEC-07 and
  UI-17 ship as described and got no note.

## docs/errors.md

- Implementation note (E): `docs/errors.md` now has headings for TAE8101-TAE8111 and TAE8201 (TS,
  titles copied from `realtime_errors.ts` and `codegen_errors.ts`), TAE8901-TAE8916 (C#, titles
  from contract §13) and TAE9708. The TAE8xxx range row stays as it was (its text "80xx-84xx TS
  client" already covers 81xx and 82xx).
- Implementation note (E): `packages/engine/src/errors_catalog_test.ts` (stream D) fails on this
  stream's commit alone until the other streams land: it must register `realtimeErrorTemplates`
  (net catalog, TAE81xx) and `codegenErrorTemplates` (TAE8201, outside the engine catalog, like
  `TOOL_CATALOGS`; its prefix `^TAE82\d\d$`), stream D must add TAE9708 to a TAE97xx tool catalog
  with the exact title ``Invalid `--clients` value`` (the heading text after the code), and stream
  B must add the TAE89xx constants to `ToyArtErrorCodes.cs` (the test reads `= "TAE89nn";`) with the
  titles of contract §13 (`ErrorCodeDocsTests.cs` compares them with the headings).
- Implementation note (E): the server entries name `ServerErrors.Realtime.cs` (the file contract
  §13 fixes) as "Source" instead of a factory name, because stream B chooses the factory names. If
  B's names exist when integrating, the lines may switch to the `Factory:` form of TAE85xx-88xx.
- Implementation note (E): TAE8905 also lists "an `OwnedUpdate` for another connection's Player
  id" (contract §9.8 step 1 calls the whole message malformed, §4.3).

## Other decisions

- Implementation note (E): `CONTEXT.md` adds the seven §16.4 terms in "Multiplayer and authority"
  and updates two existing entries: the Access Token is now also sent in the realtime `Hello`, and
  Session's _Avoid_ points at the new term Realtime Connection instead of "a transport, M09".
- Implementation note (E): ADR 0010's status reads "Accepted (TS codec superseded by 0068)" in the
  ADR index and in the ADR file's Status line only (the rest of the accepted ADR is unchanged).
- Implementation note (E): `docs/architecture/overview.md` makes the Realtime and Rooms links
  solid (Realtime also links to Auth, which validates Access Tokens, and Rooms to Protocol), adds
  an M09 replication sequence above the target one, and adds `/ws` and `--clients` to the dev
  topology. The section text "Solid boxes exist since M06" became "Solid links", which is what the
  diagram actually distinguishes.
- Implementation note (E): `docs/multiplayer.md` documents testing a generated Game with tabs at
  `http://localhost:5000/#tab-guest` (contract §12 makes `#tab-guest` engine behaviour in every
  dev build; `--clients` stays engine-only per §17). Its `toyBadge` example uses the field builders
  (`field.string({ maxLength: 16 })`, `field.number({ min: 0, max: 360 })`) as §16.1 describes the
  sandbox Component; stream D's actual definition may differ in detail.
