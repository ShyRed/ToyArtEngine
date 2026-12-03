using ToyArtEngine.Protocol;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.OpenWorld.Hosting;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Bandwidth;

/// <summary>
/// M13 contract §19.1 (NET-19, PERF-04): eight Players spread at least 8 Chunks apart in one Open
/// World Room, each walking at 4 m/s with networked Entities around it, receive only Entities within
/// <c>InterestRadius</c> and at most 16 KB/s of Snapshots and other realtime messages on average; Chunk
/// replies have their own budget (<c>OpenWorld:ChunkBytesPerSecond</c>) and are not counted.
/// </summary>
public sealed class RelevanceTests
{
    private const int Clients = 8;
    private const int SpacingChunks = 8;
    private const double StepPerTick = 0.2; // 4 m/s at 20 Hz.

    [Fact]
    public async Task EightSpreadPlayersGetOnlyNearbyEntitiesWithinTheBudget()
    {
        var entities = new List<NetworkedEntityInfo>();
        for (var i = 0; i < Clients; i++)
        {
            var x = StartX(i);
            entities.Add(AuthorityKit.Entity($"crate-{i}-a", x + 5, 20));
            entities.Add(AuthorityKit.Entity($"crate-{i}-b", x + 70, 20));
            entities.Add(AuthorityKit.Entity($"crate-{i}-c", x - 60, 90));
        }

        await using var kit = new OpenWorldKit(
            configure: options => options.MaxPlayersPerWorld = Clients,
            level: info => info with { NetworkedEntities = entities });
        var players = new List<(Player Player, FakeRoomClient Client)>();
        Room? room = null;
        for (var i = 0; i < Clients; i++)
        {
            var joined = kit.Authority.Join(OpenWorldKit.World);
            room = joined.Room;
            kit.Authority.Place(room, joined.Player, joined.Client, StartX(i), 10, OpenWorldKit.World);
            players.Add((joined.Player, joined.Client));
        }

        var z = 10.0;
        for (var tick = 0; tick < 40; tick++)
        {
            z = Walk(kit, room!, players, z); // Streaming and spawns settle.
        }

        foreach (var (_, client) in players)
        {
            client.Clear();
        }

        var radius = kit.Authority.Kit.Settings.InterestRadius;
        var violations = new List<string>();
        const int Ticks = 600; // 30 s.
        var bytes = new long[Clients];
        for (var tick = 0; tick < Ticks; tick++)
        {
            z = Walk(kit, room!, players, z);
            for (var i = 0; i < Clients; i++)
            {
                var centre = ChunkKey.FromPosition(StartX(i), z);
                foreach (var message in players[i].Client.Messages)
                {
                    if (!IsChunkReply(message))
                    {
                        bytes[i] += ProtocolCodec.Encode(message).Length;
                    }

                    if (message is Snapshot snapshot)
                    {
                        violations.AddRange(Outside(room!, snapshot, centre, radius, i));
                    }
                }

                players[i].Client.Clear();
            }
        }

        Assert.Empty(violations);
        Assert.All(bytes, total => Assert.InRange(total / 30.0, 1, 16 * 1024));
    }

    [Fact]
    public async Task AClientStreamingChunksEveryTickStaysWithinTheReplyBudget()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        var window = new List<ChunkKey>();
        for (var x = -2; x <= 2; x++)
        {
            for (var z = -2; z <= 2; z++)
            {
                window.Add(new ChunkKey(x, z));
            }
        }

        // Asks for full Critical Data of four Chunks every Tick (now, nothing known) and drops them again,
        // the worst a client can do inside the request limits.
        long Stream(int ticks)
        {
            long sent = 0;
            for (var tick = 0; tick < ticks; tick++)
            {
                OpenWorldKit.Release(player, [.. window]);
                OpenWorldKit.Request(player, client, [.. Enumerable.Range(tick * 4, 4).Select(i => window[i % window.Count]).Select(chunk => OpenWorldKit.Want(chunk.X, chunk.Z))]);
                kit.Authority.Tick(room);
                sent += client.Messages.Where(IsChunkReply).Sum(message => (long)ProtocolCodec.Encode(message).Length);
                client.Clear();
            }

            return sent;
        }

        OpenWorldKit.Request(player, client, [.. window.Select(chunk => OpenWorldKit.Want(chunk.X, chunk.Z, ChunkDetail.Low, ChunkPriority.Ahead))]);
        await kit.Authority.TickUntilAsync(room, () => window.All(chunk => room.ChunkSlots.TryGetValue(chunk, out var slot) && slot.State != OpenWorldChunkState.Loading));
        Stream(200); // 10 s: the bucket and its overdraft settle.
        const int Seconds = 60;
        var bytes = Stream(Seconds * 20);

        // One reply is ~13 KB, so four replies every Tick would be ~1 MB/s; the reply bucket holds the
        // stream to its rate, plus at most one burst and one second of debt over the minute.
        var rate = new ToyArtOptions().OpenWorld.ChunkBytesPerSecond;
        Assert.InRange(bytes / (double)Seconds, rate / 2.0, rate + (((2 * rate) + (16 * 1024)) / (double)Seconds));
    }

    private static bool IsChunkReply(IProtocolMessage message) => message is CriticalData or ChunkSummary or ChunkEdits;

    private static double StartX(int client) => (client * SpacingChunks * 64.0) + 10;

    private static double Walk(OpenWorldKit kit, Room room, List<(Player Player, FakeRoomClient Client)> players, double z)
    {
        z += StepPerTick;
        for (var i = 0; i < players.Count; i++)
        {
            AuthorityKit.Post(players[i].Player, players[i].Client, kit.Authority.State(players[i].Player.NetId, StartX(i), z, level: OpenWorldKit.World));
        }

        kit.Authority.Tick(room);
        return z;
    }

    private static IEnumerable<string> Outside(Room room, Snapshot snapshot, ChunkKey centre, int radius, int client)
    {
        var transforms = snapshot.Spawns.Select(spawn => (spawn.NetId, (NetTransform?)spawn.Transform))
            .Concat(snapshot.Updates.Select(update => (update.NetId, update.Transform ?? (room.Entities.TryGetValue(update.NetId, out var entity) ? entity.Transform?.ToNet() : null))));
        foreach (var (netId, transform) in transforms)
        {
            if (transform is null || Math.Max(Math.Abs(transform.ChunkX - centre.X), Math.Abs(transform.ChunkZ - centre.Z)) > radius)
            {
                yield return $"client {client} got Net Id {netId} at ({transform?.ChunkX}, {transform?.ChunkZ}), centre {centre}";
            }
        }
    }
}
