using System.Diagnostics;
using Microsoft.Data.Sqlite;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.Tests.Template;
using ToyGame.Server.Generated;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// M10 exit criterion 6 with the template Game (contract §10.5, §10.7, §14.1, §16.1): a Player
/// collects two marbles and drops one; the server stops gracefully (within 10 s) and starts again on
/// the same database; the Player rejoins at its saved position with the same inventory, the two
/// collected marbles stay removed and the dropped one (an Edit Layer place) is still there.
/// </summary>
public sealed class RestartTests : IDisposable
{
    private static readonly TimeSpan StopBudget = TimeSpan.FromSeconds(10);
    private readonly string _folder = Path.Combine(Path.GetTempPath(), "toyart-tests", "template-restart-" + Guid.NewGuid().ToString("N"));

    [Fact]
    public async Task ARestartKeepsThePositionTheInventoryAndTheDroppedMarble()
    {
        string token;
        string droppedId;
        await using (var first = await TemplateGame.StartAsync(_folder))
        {
            token = await RealtimeTestClient.GuestTokenAsync(first);
            var (client, welcome, joined) = await TemplateGame.JoinAsync(first, token);
            await using var _ = client;

            // marble-1 lies at (3, 0), marble-3 at (0, -3.5).
            await TemplateGame.MoveAsync(first, client, welcome, joined, 1, 2.5, 0.5);
            Assert.True((await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = "marble-1" }, 1)).Ok);
            await TemplateGame.MoveAsync(first, client, welcome, joined, 2, 0.5, -3);
            Assert.True((await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = "marble-3" }, 2)).Ok);
            var dropped = await TemplateGame.CallAsync(client, GameProtocol.DropMarble, new DropMarbleRequest(), 3);
            Assert.True(dropped.Ok, dropped.Error?.Code);
            droppedId = GameProtocol.DropMarble.Result.Decode(dropped.Payload).StableId;

            var started = Stopwatch.GetTimestamp();
            var stopping = first.App.StopAsync(TestContext.Current.CancellationToken);
            var disconnect = await client.ExpectAsync<Disconnect>();
            await stopping;
            var elapsed = Stopwatch.GetElapsedTime(started);

            Assert.Equal(DisconnectReason.ServerShutdown, disconnect.Reason);
            Assert.True(elapsed < StopBudget, $"The graceful stop took {elapsed}.");
        }

        await using var second = await TemplateGame.StartAsync(_folder);
        var (again, _, rejoined) = await TemplateGame.JoinAsync(second, token);
        await using var __ = again;

        Assert.NotNull(rejoined.Spawn);
        var (x, _, z) = Quantization.DequantizePosition(rejoined.Spawn, TemplateGame.ChunkSize);
        Assert.Equal((0.5, -3.0), (Math.Round(x, 2), Math.Round(z, 2)));
        Assert.Equal(1, await TemplateGame.MarblesAsync(again));
        var editOps = await TemplateGame.ReceivedAsync<EditOps>(again, message => message.Full);
        Assert.Contains(editOps.Ops, op => op.Kind == EditOpKind.Remove && op.StableId == "marble-1");
        Assert.Contains(editOps.Ops, op => op.Kind == EditOpKind.Remove && op.StableId == "marble-3");
        Assert.Contains(editOps.Ops, op => op.Kind == EditOpKind.Place && op.StableId == droppedId && op.Prefab == "prefab.marble");

        // The dropped marble is a live networked Entity again: it can be collected after the restart.
        var collected = await TemplateGame.CallAsync(again, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = droppedId }, 1);
        Assert.True(collected.Ok, collected.Error?.Code);
    }

    /// <inheritdoc/>
    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        try
        {
            Directory.Delete(_folder, recursive: true);
        }
        catch (IOException)
        {
            // Left for the OS temp cleanup.
        }
        catch (UnauthorizedAccessException)
        {
            // Same.
        }
    }
}
