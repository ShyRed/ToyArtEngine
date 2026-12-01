using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.Tests.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// M10 contract §10.3–§10.7 over a real database: a Room's shutdown batch goes through the writer
/// into SQLite, and a new Room on the same database loads the Game World's Edit ops and the Player
/// save (position, Game data) back.
/// </summary>
public sealed class PersistenceRoundTripTests
{
    private const string AccountId = "019ad4a0-0000-7000-8000-0000000000e1";

    [Fact]
    public async Task ARoomShutDownOnOneDatabaseComesBackInTheNextRoom()
    {
        using var temp = new TempDatabase();
        temp.Runner().Run();
        temp.Execute($"INSERT INTO accounts (id, display_name, created_at, last_seen_at) VALUES ('{AccountId}', 'Tess', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');");
        string placed;

        await using (var writer = await StartWriterAsync(temp))
        {
            await using var kit = new RoomTestKit(services: Services(temp, writer));
            var (player, client) = kit.Connect(AccountId);
            var (room, joined) = kit.QuickJoin(player, client);
            var nowMs = await PersistenceTestKit.TickUntilLoadedAsync(room, 1000);
            RoomTestKit.Post(player, client, 1, kit.State(joined.PlayerNetId, 12, 0.5, -3));
            room.Tick(nowMs + 50);
            placed = room.EditLayers.Place("prefab.crate", new Vector3d(2, 0, 2));
            Assert.Single(room.Members.Values).PlayerData.Set("quest", PayloadCodecs.Int32, 4);

            var done = new TaskCompletionSource();
            room.Post(new ShutdownCommand(done));
            room.Tick(nowMs + 100);
            Assert.Empty(await writer.DrainAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken));
        }

        await using (var writer = await StartWriterAsync(temp))
        {
            var saves = new DatabasePlayerSaveStore(new PlayerSaveRepository(temp.Database));
            var save = await saves.LoadAsync(AccountId, "level.test", TestContext.Current.CancellationToken);
            Assert.NotNull(save);
            Assert.Equal((12.0, 0.5, -3.0), (Math.Round(save.Position.X, 3), Math.Round(save.Position.Y, 3), Math.Round(save.Position.Z, 3)));

            await using var kit = new RoomTestKit(services: Services(temp, writer));
            var (player, client) = kit.Connect(AccountId);
            var (room, _) = kit.QuickJoin(player, client);
            var nowMs = await PersistenceTestKit.TickUntilLoadedAsync(room, 1000);
            room.Post(new PlayerSaveLoadedCommand(player, "level.test", save, Failed: false));
            room.Tick(nowMs + 50);

            var full = Assert.Single(client.Messages.OfType<EditOps>());
            Assert.True(full.Full);
            Assert.Equal(placed, Assert.Single(full.Ops).StableId);
            Assert.True(Assert.Single(room.Members.Values).PlayerData.TryGet("quest", PayloadCodecs.Int32, out var quest));
            Assert.Equal(4, quest);
        }
    }

    private static RoomServices Services(TempDatabase temp, PersistenceWriter writer)
    {
        var worlds = new DatabaseWorldStore(new EditOpRepository(temp.Database), new WorldEntityRepository(temp.Database));
        return PersistenceTestKit.Services(writer, worlds, new DatabasePlayerSaveStore(new PlayerSaveRepository(temp.Database)));
    }

    private static async Task<PersistenceWriter> StartWriterAsync(TempDatabase temp)
    {
        var metrics = new ServiceCollection().AddMetrics().BuildServiceProvider().GetRequiredService<IMeterFactory>();
        var writer = new PersistenceWriter(new PersistenceCommitter(temp.Database), TimeProvider.System, new ToyArtMetrics(metrics), NullLoggerFactory.Instance);
        await writer.StartAsync(TestContext.Current.CancellationToken);
        return writer;
    }
}
