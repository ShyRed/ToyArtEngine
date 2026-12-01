using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// M10 contract §10.7 (SRV-25): on shutdown a Room queues its final batch with every member's Player
/// save before it sends <c>Disconnect{serverShutdown}</c>, then stops; the Room shutdown waits for
/// every Room and drains the writer within the budget, else logs TAE8939.
/// </summary>
public sealed class ShutdownTests
{
    [Fact]
    public async Task TheFinalBatchIsQueuedBeforeTheMembersAreDisconnected()
    {
        var disconnectedAtEnqueue = new List<bool>();
        FakeRoomClient? client = null;
        var writer = new RecordingWriter();
        writer.OnEnqueue = _ => disconnectedAtEnqueue.Add(client!.DisconnectedWith is not null);
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, player, joinedClient, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        client = joinedClient;
        room.Tick(nowMs + kit.Settings.FlushIntervalMs + 100);
        RecordingWriter.Complete(Assert.Single(writer.Batches), succeeded: true);
        disconnectedAtEnqueue.Clear();
        var done = new TaskCompletionSource();

        room.Post(new ShutdownCommand(done));
        room.Tick(nowMs + kit.Settings.FlushIntervalMs + 200);

        Assert.True(done.Task.IsCompletedSuccessfully);
        Assert.Equal([false], disconnectedAtEnqueue);
        Assert.Equal(player.AccountId, Assert.Single(writer.Batches[^1].Saves).AccountId); // Saved although unchanged.
        Assert.Equal(DisconnectReason.ServerShutdown, client.DisconnectedWith);
        Assert.IsType<Disconnect>(client.Messages[^1]);
        Assert.True(room.IsClosed);
    }

    [Fact]
    public async Task TheRoomShutdownWaitsForEveryRoomThenDrainsTheWriter()
    {
        await using var harness = new Harness();
        var (room, _, client, nowMs) = await PersistenceTestKit.JoinPlacedAsync(harness.Kit);

        var shutdown = harness.Shutdown.ShutdownAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        room.Tick(nowMs + 50);
        await shutdown.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken);

        Assert.Single(harness.Committer.Batches);
        Assert.Equal(DisconnectReason.ServerShutdown, client.DisconnectedWith);
        Assert.DoesNotContain(harness.Logs.Lines, line => line.Message.Contains("TAE8939", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ARoomThatDoesNotAnswerInTimeIsReportedWithTae8939()
    {
        await using var harness = new Harness();
        var (room, _, _, _) = await PersistenceTestKit.JoinPlacedAsync(harness.Kit);

        await harness.Shutdown.ShutdownAsync(TimeSpan.FromMilliseconds(100), TestContext.Current.CancellationToken);

        var line = Assert.Single(harness.Logs.Lines, line => line.Message.Contains("TAE8939", StringComparison.Ordinal));
        Assert.Equal(LogLevel.Warning, line.Level);
        Assert.Contains(room.Id, line.Message, StringComparison.Ordinal);
    }

    /// <summary>A Room kit over a real writer (in-memory committer) and the Room shutdown.</summary>
    private sealed class Harness : IAsyncDisposable
    {
        private readonly ServiceProvider _services = new ServiceCollection().AddMetrics().BuildServiceProvider();
        private readonly ILoggerFactory _loggers;

        public Harness()
        {
            _loggers = LoggerFactory.Create(builder => builder.AddProvider(Logs));
            Writer = new PersistenceWriter(Committer, TimeProvider.System, new ToyArtMetrics(_services.GetRequiredService<IMeterFactory>()), _loggers);
            Writer.StartAsync(CancellationToken.None).GetAwaiter().GetResult();
            Kit = new RoomTestKit(services: PersistenceTestKit.Services(Writer));
            Shutdown = new RoomShutdown(Kit.Manager, Writer, TimeProvider.System, _loggers);
        }

        public CapturingLoggerProvider Logs { get; } = new();

        public MemoryCommitter Committer { get; } = new();

        public PersistenceWriter Writer { get; }

        public RoomTestKit Kit { get; }

        public RoomShutdown Shutdown { get; }

        public async ValueTask DisposeAsync()
        {
            await Kit.DisposeAsync();
            await Writer.DisposeAsync();
            _loggers.Dispose();
            await _services.DisposeAsync();
        }
    }

    /// <summary>Keeps committed batches in memory.</summary>
    private sealed class MemoryCommitter : IPersistenceCommitter
    {
        private readonly System.Collections.Concurrent.ConcurrentQueue<PersistenceBatch> _batches = new();

        public IReadOnlyList<PersistenceBatch> Batches => [.. _batches];

        public Task CommitAsync(PersistenceBatch batch, DateTimeOffset now, CancellationToken cancellationToken)
        {
            _batches.Enqueue(batch);
            return Task.CompletedTask;
        }
    }
}
