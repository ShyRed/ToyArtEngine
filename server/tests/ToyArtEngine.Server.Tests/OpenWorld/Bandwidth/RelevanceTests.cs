using ToyArtEngine.Protocol;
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
/// <c>InterestRadius</c> and at most 16 KB/s on average.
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
                    bytes[i] += ProtocolCodec.Encode(message).Length;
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
