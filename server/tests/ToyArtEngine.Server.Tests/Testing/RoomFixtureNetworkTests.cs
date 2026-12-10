using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using ToyArtEngine.Testing;
using Xunit;

namespace ToyArtEngine.Server.Tests.Testing;

/// <summary>
/// M24 contract §6.3, §6.4 (QA-25): a <see cref="RoomFixture"/> Player's link has a seeded delay line
/// both ways on the fixture clock (latency, jitter, loss that stalls but never reorders), read through
/// <see cref="FixturePlayer.Received{T}"/> and <see cref="FixturePlayer.ReceivedTick{T}"/>; the
/// <c>world_edits</c> "within 2 server Ticks" and the <c>authority</c> request, grant, deny and
/// transfer checks moved here from the browser.
/// </summary>
public sealed class RoomFixtureNetworkTests : IDisposable
{
    /// <summary>A little more than <c>Realtime:OwnershipCooldown</c> (250 ms).</summary>
    private static readonly TimeSpan OwnershipCooldown = TimeSpan.FromMilliseconds(300);

    private readonly FixtureContent _content = new();

    /// <inheritdoc/>
    public void Dispose() => _content.Dispose();

    [Fact]
    public async Task WithoutConditionsEveryMessageArrivesInTheTickItIsSent()
    {
        await using var fixture = await Start();
        var ada = fixture.Join("Ada");
        fixture.Tick(3);

        var tick = fixture.ServerTick - 1;
        Assert.Equal(tick, ada.ReceivedTick<Snapshot>(snapshot => snapshot.ServerTick == tick));
        Assert.NotEmpty(ada.Received<RoomJoined>());
        Assert.Null(ada.ReceivedTick<Correction>());
    }

    [Fact]
    public async Task LatencyDelaysDeliveryByItsTicksAndInboundMovesArriveLate()
    {
        await using var fixture = await Start();
        var ada = fixture.Join("Ada");
        var ben = fixture.Join("Ben", network: new NetworkConditions(LatencyMs: 100));
        fixture.Tick(5);

        var tick = fixture.ServerTick - 4;
        Assert.Equal(tick, ada.ReceivedTick<Snapshot>(snapshot => snapshot.ServerTick == tick));
        Assert.Equal(tick + 2, ben.ReceivedTick<Snapshot>(snapshot => snapshot.ServerTick == tick)); // 100 ms = 2 Ticks at 20 Hz
        Assert.Null(ben.ReceivedTick<Snapshot>(snapshot => snapshot.ServerTick == fixture.ServerTick - 1));

        ben.MoveTo(new Vector3d(8, 0, 7));
        Assert.Equal(8, ben.Player.CharacterPosition!.Value.X, 2);
    }

    [Theory]
    [InlineData(40, 20, 0, 1)] // jitter alone bunches two steps into one Tick
    [InlineData(80, 20, 5, 2)] // a lost step holds back the steps behind it
    [InlineData(20, 30, 30, 7)]
    public async Task MoveToWalksFarUnderJitterAndLossWithoutACorrection(int latencyMs, int jitterMs, double lossPercent, int seed)
    {
        await using var fixture = await Start();
        var ada = fixture.Join("Ada", network: new NetworkConditions(latencyMs, jitterMs, lossPercent, seed));
        fixture.Tick(4);

        Vector3d[] targets = [new(40, 0, 0), new(0, 0, 30), new(-35, 0, -10), new(25, 0, 25)];
        foreach (var target in targets)
        {
            ada.MoveTo(target);
            var reached = ada.Player.CharacterPosition!.Value;
            Assert.Equal(target.X, reached.X, 2);
            Assert.Equal(target.Z, reached.Z, 2);
        }

        Assert.Empty(ada.Received<Correction>());
    }

    [Fact]
    public async Task LossStallsLaterMessagesButNeverReordersThem()
    {
        await using var fixture = await Start();
        var ada = fixture.Join("Ada", network: new NetworkConditions(LatencyMs: 20, JitterMs: 30, LossPercent: 30, Seed: 7));
        fixture.Tick(60);

        var ticks = ada.Received<Snapshot>().Select(snapshot => snapshot.ServerTick).ToList();
        Assert.True(ticks.Count > 40, $"{ticks.Count} Snapshots delivered");
        Assert.Equal(ticks.Order().ToList(), ticks);
        var lateness = ticks.Select(sent => (long)ada.ReceivedTick<Snapshot>(snapshot => snapshot.ServerTick == sent)!.Value - sent).ToList();
        Assert.Contains(lateness, late => late >= 4); // a lost message waits 200 ms more
        Assert.Contains(lateness, late => late <= 1);
    }

    [Fact]
    public async Task OneSeedRepeatsTheSameDelays()
    {
        static async Task<IReadOnlyList<uint?>> Run(FixtureContent content)
        {
            await using var fixture = await RoomFixture.StartAsync(new RoomFixtureOptions { ContentRoot = content.Root, Level = FixtureContent.Yard });
            var ada = fixture.Join("Ada", network: new NetworkConditions(JitterMs: 120, LossPercent: 20, Seed: 3));
            fixture.Tick(40);
            return [.. Enumerable.Range(10, 20).Select(tick => ada.ReceivedTick<Snapshot>(snapshot => snapshot.ServerTick == tick))];
        }

        Assert.Equal(await Run(_content), await Run(_content));
    }

    [Fact]
    public async Task WorldEditsAnEditOpReachesTheOtherPlayerWithinTwoServerTicks()
    {
        await using var fixture = await Start(engine => engine
            .AddGameProtocol(GameProtocol.Instance)
            .AddGameActionHandler<CollectMarbleRequest, CollectMarbleResult, EditingHandler>(GameProtocol.CollectMarble));
        var ada = fixture.Join("Ada");
        var ben = fixture.Join("Ben");
        var slow = fixture.Join("Slow", network: new NetworkConditions(LatencyMs: 100));
        fixture.Tick(2);

        var actionTick = fixture.ServerTick;
        var outcome = await fixture.CallAsync(ada, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = "npc" });
        fixture.Tick(4);

        Assert.True(outcome.Ok, outcome.Error?.Code);
        static bool IsEdit(EditOps message) => !message.Full && message.Ops.Length > 0;
        var arrived = ben.ReceivedTick<EditOps>(IsEdit);
        Assert.NotNull(arrived);
        Assert.InRange(arrived.Value, actionTick, actionTick + 2);
        Assert.Equal(arrived + 2, slow.ReceivedTick<EditOps>(IsEdit)); // its 100 ms on top
        Assert.Single(ben.Received<EditOps>(), IsEdit);
    }

    [Fact]
    public async Task AuthorityTheFirstRequestToArriveWinsTheOtherIsDeniedAndAReleaseTransfers()
    {
        await using var fixture = await Start(level: FixtureContent.Crates);
        var ada = fixture.Join("Ada", network: new NetworkConditions(LatencyMs: 20));
        var ben = fixture.Join("Ben", network: new NetworkConditions(LatencyMs: 80));
        Assert.True(fixture.Room.Entities.TryGetByStableId("crate", out var crate));

        Ownership(ben, 1, crate.NetId); // Sent first, but its link is slower.
        Ownership(ada, 1, crate.NetId);
        var granted = AnswerOf(fixture, ada, 1);
        var denied = AnswerOf(fixture, ben, 1);

        Assert.True(granted.Granted, $"{granted.Reason} {granted.Code}");
        Assert.False(denied.Granted);
        Assert.Equal((OwnershipReason.Denied, "TAE8927"), (denied.Reason, denied.Code));
        Assert.True(ada.Owns(crate.NetId));

        Ownership(ada, 2, crate.NetId, release: true);
        var released = AnswerOf(fixture, ada, 2);
        Assert.True(released.Granted, $"{released.Reason} {released.Code}");
        fixture.Advance(OwnershipCooldown); // Realtime:OwnershipCooldown after the owner change (TAE8929)
        Ownership(ben, 2, crate.NetId);
        var transferred = AnswerOf(fixture, ben, 2);

        Assert.True(transferred.Granted, $"{transferred.Reason} {transferred.Code}");
        Assert.True(ben.Owns(crate.NetId));
        Assert.False(ada.Owns(crate.NetId));
    }

    private static void Ownership(FixturePlayer player, uint requestId, uint netId, bool release = false) =>
        player.Client.PostInbound(() => RoomManager.PostToRoom(player.Native, new OwnershipCommand(player.Native, player.Client, requestId, netId, release)));

    /// <summary>Ticks until <paramref name="player"/> received the answer to <paramref name="requestId"/>.</summary>
    private static OwnershipChanged AnswerOf(RoomFixture fixture, FixturePlayer player, uint requestId)
    {
        for (var tick = 0; tick < 40; tick++)
        {
            if (player.Received<OwnershipChanged>().FirstOrDefault(answer => answer.RequestId == requestId) is { } answer)
            {
                return answer;
            }

            fixture.Tick();
        }

        throw new TimeoutException($"No answer to ownership request {requestId}.");
    }

    private Task<RoomFixture> Start(Action<ToyArtEngineBuilder>? addGame = null, string level = FixtureContent.Yard) =>
        RoomFixture.StartAsync(new RoomFixtureOptions { ContentRoot = _content.Root, Level = level }, addGame);

    /// <summary>Writes an Edit Layer op on the Entity the request names and answers at once.</summary>
    public sealed class EditingHandler : IGameActionHandler<CollectMarbleRequest, CollectMarbleResult>
    {
        /// <inheritdoc/>
        public ValueTask<GameActionOutcome<CollectMarbleResult>> HandleAsync(GameActionContext context, CollectMarbleRequest request)
        {
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(request);
            context.Room.Edits.Modify(request.StableId, new Dictionary<string, byte[]>(StringComparer.Ordinal) { ["toyBadge"] = [1, 2, 3] });
            return ValueTask.FromResult(GameActionOutcome<CollectMarbleResult>.Success(new CollectMarbleResult { ItemId = "edit", Count = 1, Total = 1 }));
        }
    }
}
