using System.Diagnostics;
using ToyArtEngine.Server;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Testing;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyGame.Server.Tests;

/// <summary>
/// The meadow Open World in a <see cref="RoomFixture"/>: the Game's own registrations and content,
/// plus helpers to wait for the camp and to gather wood the way a client does (the built-in
/// <c>PickUp</c>).
/// </summary>
public static class Meadow
{
    /// <summary>The meadow Level's Asset ID.</summary>
    public const string Level = "level.meadow";

    /// <summary>Starts the meadow's Open World Room with the Game's rules.</summary>
    /// <param name="configure">Engine options to change (default: none).</param>
    /// <returns>The fixture; dispose it.</returns>
    public static Task<RoomFixture> StartAsync(Action<ToyArtOptions>? configure = null) => RoomFixture.StartAsync(
        new RoomFixtureOptions { ContentRoot = GameContent.Root, Level = Level, Configure = configure },
        engine => engine.AddToyGameRules());

    /// <summary>
    /// Ticks until the camp exists on the server. In an Open World the server loads a Chunk (its
    /// Edit Layer and Critical Data, off the Room thread) once a Player Character stands near it,
    /// and spawns the Chunk's networked Level Entities (the bell, the wood) after that.
    /// </summary>
    /// <param name="fixture">The fixture, with at least one Player joined.</param>
    /// <exception cref="TimeoutException">The camp did not load within 30 s of wall time.</exception>
    public static void WaitForTheCamp(RoomFixture fixture)
    {
        ArgumentNullException.ThrowIfNull(fixture);
        var clock = Stopwatch.StartNew();
        while (!fixture.Room.Entities.TryGetByStableId(RingBellHandler.Bell, out _))
        {
            if (clock.Elapsed > TimeSpan.FromSeconds(30))
            {
                throw new TimeoutException("The camp's Chunk did not load.");
            }

            fixture.Tick();
            Thread.Sleep(5);
        }
    }

    /// <summary>The position of a networked Entity of the camp.</summary>
    /// <param name="fixture">The fixture.</param>
    /// <param name="stableId">The Entity's Stable ID in the Level.</param>
    /// <returns>Where it is.</returns>
    public static Vector3d PositionOf(RoomFixture fixture, string stableId)
    {
        ArgumentNullException.ThrowIfNull(fixture);
        Assert.True(fixture.Room.Entities.TryGetByStableId(stableId, out var entity), $"{stableId} exists");
        return entity.Position;
    }

    /// <summary>
    /// Walks <paramref name="player"/> to <paramref name="target"/> in steps of at most 2 m per Tick,
    /// as a client would (<see cref="FixturePlayer.MoveTo"/> also splits a long move into steps the
    /// server's speed check accepts, about 3.6 m per Tick at 20 Hz; the shorter steps here give the
    /// Room more Ticks to load the Chunks on the way).
    /// </summary>
    /// <param name="player">The Player.</param>
    /// <param name="target">Where the Player Character goes.</param>
    public static void WalkTo(FixturePlayer player, Vector3d target)
    {
        ArgumentNullException.ThrowIfNull(player);
        var from = player.Player.CharacterPosition ?? target;
        var steps = Math.Max(1, (int)Math.Ceiling(from.DistanceTo(target) / 2));
        for (var step = 1; step <= steps; step++)
        {
            var t = (double)step / steps;
            player.MoveTo(new Vector3d(
                from.X + ((target.X - from.X) * t),
                from.Y + ((target.Y - from.Y) * t),
                from.Z + ((target.Z - from.Z) * t)));
        }
    }

    /// <summary>
    /// Sends a <c>BuildPlace</c>, and while the server answers that a touched Chunk is not loaded
    /// yet (TAE8953, the Chunks next to a Player load off the Room thread), ticks and sends it
    /// again, as Build Mode lets a Player try again.
    /// </summary>
    /// <param name="fixture">The fixture.</param>
    /// <param name="player">The Player who builds.</param>
    /// <param name="request">What to build where.</param>
    /// <returns>The first answer that is not TAE8953.</returns>
    /// <exception cref="TimeoutException">The Chunk did not load within 30 s of wall time.</exception>
    public static async Task<GameActionOutcome<BuildPlaceResult>> BuildAsync(
        RoomFixture fixture, FixturePlayer player, BuildPlaceRequest request)
    {
        ArgumentNullException.ThrowIfNull(fixture);
        var clock = Stopwatch.StartNew();
        while (true)
        {
            var built = await fixture.CallAsync(player, EngineActions.BuildPlace, request);
            if (built.Error?.Code != ToyArtErrorCodes.ChunkNotLoaded)
            {
                return built;
            }

            if (clock.Elapsed > TimeSpan.FromSeconds(30))
            {
                throw new TimeoutException("The Chunk to build in did not load.");
            }

            fixture.Tick();
            Thread.Sleep(5);
        }
    }

    /// <summary>Walks <paramref name="player"/> to the logs <c>wood-1</c> to <c>wood-<paramref name="count"/></c> and picks each up.</summary>
    /// <param name="fixture">The fixture.</param>
    /// <param name="player">The Player who gathers.</param>
    /// <param name="count">How many logs (the camp has six).</param>
    /// <returns>A task that completes once every log is in the inventory.</returns>
    public static async Task GatherWoodAsync(RoomFixture fixture, FixturePlayer player, int count)
    {
        ArgumentNullException.ThrowIfNull(fixture);
        ArgumentNullException.ThrowIfNull(player);
        for (var i = 1; i <= count; i++)
        {
            Assert.True(fixture.Room.Entities.TryGetByStableId($"wood-{i}", out var log), $"wood-{i} exists");
            WalkTo(player, log.Position);
            var picked = await fixture.CallAsync(player, EngineActions.PickUp, new PickUpRequest { NetId = log.NetId });
            Assert.True(picked.Ok, picked.Error?.Code);
        }
    }
}
