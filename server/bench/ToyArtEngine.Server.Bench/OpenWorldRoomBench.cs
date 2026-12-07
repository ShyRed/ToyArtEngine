using System.Diagnostics;
using System.Globalization;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Testing;

namespace ToyArtEngine.Server.Bench;

/// <summary>
/// <c>server/room.openWorld.tick64</c> and <c>server/room.snapshot.encode64</c> (M18 §15.2): one Open
/// World Room of the bench Level with 64 in-process members, each walking a circle at 3 m/s around
/// its own centre near the spawn (so every member is relevant to every other). The tick bench is the
/// mean of <see cref="Room.Tick"/> over <see cref="MeasuredTicks"/> Ticks after
/// <see cref="WarmupTicks"/>; the encode bench encodes one member's Snapshot with all 63 other
/// Player Characters in it with the MessagePack codec of the realtime connections.
/// </summary>
internal sealed class OpenWorldRoomBench : IServerBench
{
    /// <summary>Members of the Room.</summary>
    public const int Members = 64;

    /// <summary>Ticks before measuring.</summary>
    public const int WarmupTicks = 200;

    /// <summary>Measured Ticks.</summary>
    public const int MeasuredTicks = 600;

    private const int TickRateHz = 20;
    private const double WalkSpeedMs = 3;
    private const string EncodeId = "server/room.snapshot.encode64";
    private static readonly TimeSpan WallClockLimit = TimeSpan.FromSeconds(60);

    /// <inheritdoc/>
    public string Id => "server/room.openWorld.tick64";

    /// <inheritdoc/>
    public async Task<IReadOnlyList<BenchResult>> RunAsync()
    {
        using var content = new BenchContent();
        await using var fixture = await RoomFixture.StartAsync(new RoomFixtureOptions
        {
            ContentRoot = content.Root,
            Level = BenchContent.World,
            TickRateHz = TickRateHz,
            Configure = options => options.MaxPlayersPerWorld = Math.Max(options.MaxPlayersPerWorld, Members),
        }).ConfigureAwait(false);
        var manager = fixture.Services.GetRequiredService<RoomManager>();
        var world = new BenchWorld(manager, manager.Settings.ChunkSizeMeters);
        world.JoinAll();
        world.PlaceAll();
        world.TickUntil(() => world.Room.ChunkSlots.Count > 0 && world.Room.ChunkSlots.Values.All(slot => slot.State != OpenWorldChunkState.Loading), "load the Chunks around the members");

        for (var tick = 0; tick < WarmupTicks; tick++)
        {
            world.Step();
        }

        var tickMs = 0.0;
        for (var tick = 0; tick < MeasuredTicks; tick++)
        {
            tickMs += world.Step();
        }

        var snapshot = world.SnapshotOfAllOthers();
        var encodeMs = BenchCatalog.MeanMs(warmups: 200, iterations: 2000, () => RealtimeCodec.Encode(RealtimeEncoding.MessagePack, snapshot));
        Console.WriteLine(string.Create(CultureInfo.InvariantCulture, $"  (encoded Snapshot: {snapshot.Spawns.Length} spawns, {snapshot.Updates.Length} updates; Room tick profile over the ring: mean {world.Room.TickProfiler.Summarize().Tick.MeanMs:0.000} ms)"));
        return [new BenchResult(Id, tickMs / MeasuredTicks), new BenchResult(EncodeId, encodeMs)];
    }

    /// <summary>The Room and its members.</summary>
    private sealed class BenchWorld(RoomManager manager, int chunkSizeMeters)
    {
        private readonly List<Player> _players = [];
        private readonly List<(double X, double Y, double Z, double Radius, double Phase)> _walks = [];
        private long _nowMs = 1000;
        private uint _clientSeq;
        private Room? _room;

        public List<BenchClient> Clients { get; } = [];

        public Room Room => _room ?? throw new InvalidOperationException("No member joined yet.");

        /// <summary>Quick joins every member and ticks until each has its RoomJoined.</summary>
        public void JoinAll()
        {
            for (var index = 0; index < Members; index++)
            {
                var player = new Player(index + 1, Guid.NewGuid().ToString("D"), $"Bench {index + 1}");
                var client = new BenchClient();
                player.TryAttach(client, out _);
                if (manager.QuickJoin(player, client, new QuickJoin { RequestId = 1, Level = BenchContent.World }) is { } refused)
                {
                    throw new InvalidOperationException($"Member {index + 1} was refused: {refused.Reason} ({refused.Code}).");
                }

                _room ??= player.Room;
                if (!ReferenceEquals(player.Room, _room))
                {
                    throw new InvalidOperationException("The members did not land in one Open World Room.");
                }

                _players.Add(player);
                Clients.Add(client);
            }

            TickUntil(() => Clients.All(client => client.Joined is not null || client.Disconnected), "answer every join");
            if (Clients.Any(client => client.Joined is null))
            {
                throw new InvalidOperationException("The Room disconnected a member during the join.");
            }
        }

        /// <summary>Places every Player Character on a circle around the spawn (4–36 m out), one owned update each.</summary>
        public void PlaceAll()
        {
            for (var index = 0; index < Members; index++)
            {
                var spawn = Clients[index].Joined!.Spawn is { } transform
                    ? Quantization.DequantizePosition(transform, chunkSizeMeters)
                    : (X: 32.0, Y: 0.0, Z: 32.0);
                var angle = index * 2 * Math.PI / Members;
                var distance = 4 + (index % 8 * 4);
                _walks.Add((spawn.X + (Math.Cos(angle) * distance), spawn.Y, spawn.Z + (Math.Sin(angle) * distance), 2 + (index % 5), angle));
            }

            Move(0);
            Tick();
        }

        /// <summary>Moves every member one Tick along its circle, then measures one Tick.</summary>
        /// <returns>The Tick's duration in ms.</returns>
        public double Step()
        {
            Move(_nowMs / 1000.0);
            var started = Stopwatch.GetTimestamp();
            Tick();
            return Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        }

        /// <summary>
        /// The first member's Snapshot of this Tick with every other Player Character in it: built
        /// without the send budget, which spreads updates over Ticks, and as a full Snapshot when
        /// fewer than 63 Characters moved since the member's baseline.
        /// </summary>
        public Snapshot SnapshotOfAllOthers()
        {
            var member = Room.Members[_players[0].PlayerId];
            var snapshot = SnapshotBuilder.Build(member, Room.Entities, Room.ComponentNames, Room.ServerTick, _nowMs, Members);
            if (snapshot.Spawns.Length + snapshot.Updates.Length < Members - 1)
            {
                member.ResetBaseline();
                snapshot = SnapshotBuilder.Build(member, Room.Entities, Room.ComponentNames, Room.ServerTick, _nowMs, Members);
            }

            return snapshot;
        }

        /// <summary>Ticks until <paramref name="done"/> holds, sleeping briefly for off-thread loads.</summary>
        public void TickUntil(Func<bool> done, string what)
        {
            var clock = Stopwatch.StartNew();
            while (!done())
            {
                if (clock.Elapsed > WallClockLimit)
                {
                    throw new TimeoutException($"The Room did not {what} within {WallClockLimit.TotalSeconds:0} s.");
                }

                Tick();
                Thread.Sleep(1);
            }
        }

        private void Tick()
        {
            Room.Tick(_nowMs);
            _nowMs += 1000 / TickRateHz;
        }

        private void Move(double seconds)
        {
            _clientSeq++;
            for (var index = 0; index < Members; index++)
            {
                var walk = _walks[index];
                var angle = walk.Phase + (seconds * WalkSpeedMs / walk.Radius);
                var transform = Quantization.QuantizePosition(walk.X + (Math.Cos(angle) * walk.Radius), walk.Y, walk.Z + (Math.Sin(angle) * walk.Radius), chunkSizeMeters);
                transform.Rotation = Quantization.QuantizeRotation(0, 0, 0, 1);
                var state = new OwnedEntityState
                {
                    NetId = Clients[index].Joined!.PlayerNetId,
                    Transform = transform,
                    Velocity = new NetVector(),
                    Level = BenchContent.World,
                };
                RoomManager.PostOwnedUpdate(_players[index], Clients[index], new OwnedUpdate { ClientSeq = _clientSeq, PlayerId = _players[index].PlayerId, Entities = [state] });
            }
        }
    }
}
