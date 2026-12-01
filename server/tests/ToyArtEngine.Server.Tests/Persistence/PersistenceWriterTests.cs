using System.Collections.Concurrent;
using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// M10 contract §10.6: the writer commits batches in order, reports each outcome once, retries a
/// failed batch once (TAE8937 per failure), and drains on shutdown.
/// </summary>
public sealed class PersistenceWriterTests : IAsyncDisposable
{
    private readonly ServiceProvider _services = new ServiceCollection().AddMetrics().BuildServiceProvider();
    private readonly CapturingLoggerProvider _logs = new();
    private readonly ILoggerFactory _loggers;
    private readonly MetricRecorder _metrics;

    public PersistenceWriterTests()
    {
        _loggers = LoggerFactory.Create(builder => builder.AddProvider(_logs));
        _metrics = new MetricRecorder(_services.GetRequiredService<IMeterFactory>());
    }

    [Fact]
    public async Task BatchesAreCommittedInOrderAndReportedOnce()
    {
        var committer = new FakeCommitter();
        var writer = await StartAsync(committer);
        var outcomes = new ConcurrentQueue<(long, bool)>();
        var first = Batch((id, ok) => outcomes.Enqueue((id, ok)));
        var second = Batch((id, ok) => outcomes.Enqueue((id, ok)));

        Assert.True(writer.TryEnqueue(first));
        Assert.True(writer.TryEnqueue(second));
        Assert.Empty(await writer.DrainAsync(TimeSpan.FromSeconds(5), Token));

        Assert.Equal([first.Id, second.Id], committer.Committed);
        Assert.Equal([(first.Id, true), (second.Id, true)], outcomes);
        Assert.Equal(2, _metrics.Sum(ToyArtMetrics.PersistenceBatches));
        Assert.False(writer.TryEnqueue(Batch(null)), "a drained writer refuses batches");
    }

    [Fact]
    public async Task AFailedBatchIsRetriedOnce()
    {
        var committer = new FakeCommitter { FailuresLeft = 1 };
        var writer = await StartAsync(committer);
        var outcome = new TaskCompletionSource<bool>();

        writer.TryEnqueue(Batch((_, ok) => outcome.SetResult(ok)));

        Assert.True(await outcome.Task.WaitAsync(TimeSpan.FromSeconds(5), Token));
        Assert.Equal(2, committer.Attempts);
        Assert.Single(_logs.Lines, line => line.Message.Contains("TAE8937", StringComparison.Ordinal) && line.Level == LogLevel.Error);
        Assert.Equal(1, _metrics.Sum(ToyArtMetrics.PersistenceFailures));
    }

    [Fact]
    public async Task ABatchThatFailsTwiceIsReportedAsNotWritten()
    {
        var committer = new FakeCommitter { FailuresLeft = 5 };
        var writer = await StartAsync(committer);
        var outcome = new TaskCompletionSource<bool>();

        writer.TryEnqueue(Batch((_, ok) => outcome.SetResult(ok)));

        Assert.False(await outcome.Task.WaitAsync(TimeSpan.FromSeconds(5), Token));
        Assert.Equal(2, committer.Attempts);
        Assert.Equal(2, _logs.Lines.Count(line => line.Message.Contains("TAE8937", StringComparison.Ordinal)));
        Assert.Equal(0, writer.PendingCount);
    }

    [Fact]
    public async Task ADrainThatRunsOutOfTimeListsWhatIsLeft()
    {
        var committer = new FakeCommitter { Gate = new TaskCompletionSource() };
        var writer = await StartAsync(committer);
        var stuck = Batch(null);
        writer.TryEnqueue(stuck);

        var left = await writer.DrainAsync(TimeSpan.FromMilliseconds(100), Token);

        Assert.Equal([stuck.Describe()], left);
        committer.Gate.SetResult();
        Assert.Empty(await writer.DrainAsync(TimeSpan.FromSeconds(5), Token));
    }

    public async ValueTask DisposeAsync()
    {
        _metrics.Dispose();
        _loggers.Dispose();
        await _services.DisposeAsync();
    }

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static PersistenceBatch Batch(Action<long, bool>? committed) =>
        new(PersistenceBatch.NextId(), "level.yard", [], ["crate-1"], [], [], committed);

    private async Task<PersistenceWriter> StartAsync(IPersistenceCommitter committer)
    {
        var writer = new PersistenceWriter(committer, TimeProvider.System, new ToyArtMetrics(_services.GetRequiredService<IMeterFactory>()), _loggers);
        await writer.StartAsync(Token);
        return writer;
    }

    /// <summary>Records commits; fails the first <see cref="FailuresLeft"/> attempts; waits for <see cref="Gate"/> when set.</summary>
    private sealed class FakeCommitter : IPersistenceCommitter
    {
        private readonly ConcurrentQueue<long> _committed = new();

        public int FailuresLeft { get; set; }

        public int Attempts { get; private set; }

        public TaskCompletionSource? Gate { get; init; }

        public IReadOnlyList<long> Committed => [.. _committed];

        public async Task CommitAsync(PersistenceBatch batch, DateTimeOffset now, CancellationToken cancellationToken)
        {
            Attempts++;
            if (Gate is { } gate)
            {
                await gate.Task.ConfigureAwait(false);
            }

            if (FailuresLeft > 0)
            {
                FailuresLeft--;
                throw new IOException("database is locked");
            }

            _committed.Enqueue(batch.Id);
        }
    }
}
