using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>SRV-17, M09 contract §9.8 steps 3–6: placement, speed, teleport and altitude checks and their Corrections (TAE8907).</summary>
public sealed class SanityCheckTests
{
    [Fact]
    public async Task ATwentyMetreJumpInOneUpdateIsCorrectedAsTeleportWithTheOldPosition()
    {
        await using var kit = new RoomTestKit();
        var (a, ca, room, netId) = Placed(kit, 1, 0, 1);

        RoomTestKit.Post(a, ca, 42, kit.State(netId, 21, 0, 1));
        room.Tick(1100);

        var correction = ca.Single<Correction>();
        Assert.Equal((netId, 42u, CorrectionReason.Teleport), (correction.NetId, correction.ClientSeq, correction.Reason));
        Assert.Equal(1000, correction.Transform.X);
        Assert.Equal(1000, room.Entities[netId].Transform!.Value.X);
        Assert.Equal(1, kit.Metrics.Sum("toyart.realtime.corrections", "reason=teleport"));
        Assert.Contains(kit.Logs.Lines, line => line.Level == LogLevel.Information && line.Message.StartsWith("TAE8907", StringComparison.Ordinal));
    }

    [Fact]
    public async Task MovingFasterThanTheSpeedLimitIsCorrectedAsSpeed()
    {
        await using var kit = new RoomTestKit();
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        // 50 ms later: 50 m/s · 0.05 s · 1.25 + 0.5 m = 3.625 m allowed; 4 m is too far but no teleport.
        RoomTestKit.Post(a, ca, 1, kit.State(netId, 4, 0, 0));
        room.Tick(1100);

        Assert.Equal(CorrectionReason.Speed, ca.Single<Correction>().Reason);
        Assert.Equal(1, kit.Metrics.Sum("toyart.realtime.corrections", "reason=speed"));
    }

    [Fact]
    public async Task PlausibleMovementIsStored()
    {
        await using var kit = new RoomTestKit();
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        RoomTestKit.Post(a, ca, 1, kit.State(netId, 3.5, 0, 0));
        room.Tick(1100);

        Assert.Empty(ca.Messages.OfType<Correction>());
        Assert.Equal(3500, room.Entities[netId].Transform!.Value.X);
        Assert.Equal(1100, room.Entities[netId].LastAcceptedTimeMs);
    }

    [Fact]
    public async Task AFlaggedTeleportIsAcceptedOncePerCooldown()
    {
        await using var kit = new RoomTestKit();
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        RoomTestKit.Post(a, ca, 1, kit.State(netId, 100, 0, 0, teleport: true));
        room.Tick(1100);
        RoomTestKit.Post(a, ca, 2, kit.State(netId, 200, 0, 0, teleport: true));
        room.Tick(1500);
        RoomTestKit.Post(a, ca, 3, kit.State(netId, 300, 0, 0, teleport: true));
        room.Tick(2100);

        var correction = ca.Single<Correction>();
        Assert.Equal((2u, CorrectionReason.Teleport), (correction.ClientSeq, correction.Reason));
        Assert.Equal(Quantization.QuantizePosition(300, 0, 0, 64).X, room.Entities[netId].Transform!.Value.X);
        Assert.Equal(2100, room.Entities[netId].LastTeleportTimeMs);
    }

    [Fact]
    public async Task AShortFlaggedMoveSpendsNoCooldownSoARealTeleportRightAfterItIsAccepted()
    {
        await using var kit = new RoomTestKit();
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        // The first update after a resume carries the hint although the Player barely moved (ADR 0096).
        RoomTestKit.Post(a, ca, 1, kit.State(netId, 1, 0, 0, teleport: true));
        room.Tick(1100);
        Assert.Equal(long.MinValue, room.Entities[netId].LastTeleportTimeMs);

        RoomTestKit.Post(a, ca, 2, kit.State(netId, 100, 0, 0, teleport: true));
        room.Tick(1500);

        Assert.Empty(ca.Messages.OfType<Correction>());
        Assert.Equal(Quantization.QuantizePosition(100, 0, 0, 64).X, room.Entities[netId].Transform!.Value.X);
        Assert.Equal(1500, room.Entities[netId].LastTeleportTimeMs);
    }

    [Fact]
    public async Task AShortFlaggedMoveInsideTheCooldownIsAcceptedAsMovement()
    {
        await using var kit = new RoomTestKit();
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        RoomTestKit.Post(a, ca, 1, kit.State(netId, 100, 0, 0, teleport: true));
        room.Tick(1100);
        RoomTestKit.Post(a, ca, 2, kit.State(netId, 102, 0, 0, teleport: true));
        room.Tick(1150);

        Assert.Empty(ca.Messages.OfType<Correction>());
        Assert.Equal(Quantization.QuantizePosition(102, 0, 0, 64).X, room.Entities[netId].Transform!.Value.X);
        Assert.Equal(1100, room.Entities[netId].LastTeleportTimeMs);
    }

    [Fact]
    public void AFlaggedUpdateIsATeleportOnlyBeyondTheSpeedAllowance()
    {
        var settings = RoomSettings.From(new ToyArtOptions()).Checks;
        var entity = new ServerEntity(1, 1, 0) { Transform = TransformState.From(Quantization.QuantizePosition(0, 0, 0, 64)), LastAcceptedTimeMs = 0 };
        OwnedEntityState Flagged(double x) => new() { NetId = 1, Transform = Quantization.QuantizePosition(x, 0, 0, 64), Velocity = new NetVector(), Teleport = true };

        // 50 ms step: 3.625 m allowed.
        Assert.Equal(SanityVerdict.Accept, SanityChecks.Check(entity, Flagged(3.5), 50, 1, settings));
        Assert.Equal(SanityVerdict.AcceptTeleport, SanityChecks.Check(entity, Flagged(4), 50, 1, settings));

        // Inside the cooldown a flagged move is judged like any other.
        entity.LastTeleportTimeMs = 0;
        Assert.Equal(SanityVerdict.Accept, SanityChecks.Check(entity, Flagged(3.5), 50, 1, settings));
        Assert.Equal(SanityVerdict.Speed, SanityChecks.Check(entity, Flagged(4), 50, 1, settings));
        Assert.Equal(SanityVerdict.Teleport, SanityChecks.Check(entity, Flagged(20), 50, 1, settings));
    }

    [Fact]
    public async Task DenyChecksFlaggedTeleportsLikeAnyUpdate()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.Validation.ClientTeleports = "Deny");
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        RoomTestKit.Post(a, ca, 1, kit.State(netId, 100, 0, 0, teleport: true));
        room.Tick(1100);

        Assert.Equal(CorrectionReason.Teleport, ca.Single<Correction>().Reason);
    }

    [Fact]
    public async Task BeyondTheMaxAltitudeIsCorrectedAsOutOfBounds()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.Validation.MaxAltitude = 100);
        var (a, ca, room, netId) = Placed(kit, 0, 99, 0);

        RoomTestKit.Post(a, ca, 1, kit.State(netId, 0, 101, 0));
        room.Tick(1100);

        Assert.Equal(CorrectionReason.OutOfBounds, ca.Single<Correction>().Reason);
        Assert.Equal(1, kit.Metrics.Sum("toyart.realtime.corrections", "reason=outOfBounds"));
    }

    [Fact]
    public async Task TheFirstPlacementIsExemptFromTheMovementChecks()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca);

        RoomTestKit.Post(a, ca, 1, kit.State(joined.PlayerNetId, 5000, 0, -5000));
        room.Tick(1050);

        Assert.Empty(ca.Messages.OfType<Correction>());
        Assert.NotNull(room.Entities[joined.PlayerNetId].Transform);
    }

    [Fact]
    public async Task ACorrectionIgnoresTheRestOfThatEntitysState()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca, components: ["toyBadge"]);
        RoomTestKit.Post(a, ca, 1, kit.State(joined.PlayerNetId, 0, 0, 0));
        room.Tick(1050);

        var jump = kit.State(joined.PlayerNetId, 50, 0, 0, false, new ComponentBlob { ComponentId = 1, Data = [1] });
        jump.Level = "level.elsewhere";
        RoomTestKit.Post(a, ca, 2, jump);
        room.Tick(1100);

        var entity = room.Entities[joined.PlayerNetId];
        Assert.Empty(entity.Components);
        Assert.Equal("level.test", entity.Level);
    }

    [Fact]
    public async Task ManyStatesForOneNetIdInOneMessageMoveNoFurtherThanOneStep()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.Validation.ClientTeleports = "Deny");
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        var states = Enumerable.Range(1, 5).Select(step => kit.State(netId, 3.5 * step, 0, 0)).ToArray();
        RoomTestKit.Post(a, ca, 1, states);
        room.Tick(1100);

        Assert.True(MetresFromOrigin(room, netId) <= 3.625, $"moved {MetresFromOrigin(room, netId)} m");
    }

    [Fact]
    public async Task ManyMessagesInOneTickShareOneSpeedAllowance()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.Validation.ClientTeleports = "Deny");
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        // Each message alone moves 3.5 m (within 3.625 m); together they cover 17.5 m in one 50 ms Tick.
        for (var step = 1; step <= 5; step++)
        {
            RoomTestKit.Post(a, ca, (uint)step, kit.State(netId, 3.5 * step, 0, 0));
        }

        room.Tick(1100);

        Assert.Contains(ca.Messages.OfType<Correction>(), correction => correction.Reason == CorrectionReason.Speed);
        Assert.True(MetresFromOrigin(room, netId) <= 3.625, $"moved {MetresFromOrigin(room, netId)} m");
    }

    [Fact]
    public async Task TwoMessagesInOneTickBeyondTheAllowanceTogetherAreCorrected()
    {
        await using var kit = new RoomTestKit();
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        RoomTestKit.Post(a, ca, 1, kit.State(netId, 2, 0, 0));
        RoomTestKit.Post(a, ca, 2, kit.State(netId, 4, 0, 0));
        room.Tick(1100);

        var correction = ca.Single<Correction>();
        Assert.Equal((2u, CorrectionReason.Speed), (correction.ClientSeq, correction.Reason));
        Assert.Equal(2000, room.Entities[netId].Transform!.Value.X);
    }

    [Fact]
    public async Task TwoMessagesInOneTickWithinTheAllowanceTogetherAreStored()
    {
        await using var kit = new RoomTestKit();
        var (a, ca, room, netId) = Placed(kit, 0, 0, 0);

        RoomTestKit.Post(a, ca, 1, kit.State(netId, 1.5, 0, 0));
        RoomTestKit.Post(a, ca, 2, kit.State(netId, 3, 0, 0));
        room.Tick(1100);

        // The next Tick measures from what the previous Tick accepted.
        RoomTestKit.Post(a, ca, 3, kit.State(netId, 6.5, 0, 0));
        room.Tick(1150);

        Assert.Empty(ca.Messages.OfType<Correction>());
        Assert.Equal(6500, room.Entities[netId].Transform!.Value.X);
    }

    [Fact]
    public void TheTimeStepIsClampedBetween50MsAnd1S()
    {
        var settings = RoomSettings.From(new ToyArtOptions()).Checks;
        var entity = new ServerEntity(1, 1, 0) { Transform = TransformState.From(Quantization.QuantizePosition(0, 0, 0, 64)), LastAcceptedTimeMs = 0 };
        var state = new OwnedEntityState { NetId = 1, Transform = Quantization.QuantizePosition(9, 0, 0, 64), Velocity = new NetVector() };

        // 9 m: within 10 m (no teleport), more than 3.625 m (50 ms) but less than 63 m (1 s).
        Assert.Equal(SanityVerdict.Speed, SanityChecks.Check(entity, state, 0, 1, settings));
        Assert.Equal(SanityVerdict.Accept, SanityChecks.Check(entity, state, 1000, 1, settings));
        Assert.Equal(SanityVerdict.Accept, SanityChecks.Check(entity, state, 60_000, 1, settings));

        var far = new OwnedEntityState { NetId = 1, Transform = Quantization.QuantizePosition(70, 0, 0, 64), Velocity = new NetVector() };
        Assert.Equal(SanityVerdict.Teleport, SanityChecks.Check(entity, far, 60_000, 1, settings));
    }

    [Fact]
    public void DistancesCrossChunkBordersInMetres()
    {
        var settings = RoomSettings.From(new ToyArtOptions()).Checks;
        var entity = new ServerEntity(1, 1, 0) { Transform = TransformState.From(Quantization.QuantizePosition(63.9, 0, -0.1, 64)), LastAcceptedTimeMs = 0 };
        var state = new OwnedEntityState { NetId = 1, Transform = Quantization.QuantizePosition(64.1, 0, 0.1, 64), Velocity = new NetVector() };

        Assert.Equal(SanityVerdict.Accept, SanityChecks.Check(entity, state, 50, 1, settings));
    }

    private static double MetresFromOrigin(Room room, uint netId)
    {
        var position = Quantization.DequantizePosition(room.Entities[netId].Transform!.Value.ToNet(), 64);
        return Math.Sqrt((position.X * position.X) + (position.Y * position.Y) + (position.Z * position.Z));
    }

    /// <summary>A Player in a Room whose Player Character is placed at (x, y, z) at server time 1050.</summary>
    private static (Player Player, FakeRoomClient Client, Room Room, uint NetId) Placed(RoomTestKit kit, double x, double y, double z)
    {
        var (player, client) = kit.Connect();
        var (room, joined) = kit.QuickJoin(player, client);
        RoomTestKit.Post(player, client, 0, kit.State(joined.PlayerNetId, x, y, z));
        room.Tick(1050);
        return (player, client, room, joined.PlayerNetId);
    }
}
