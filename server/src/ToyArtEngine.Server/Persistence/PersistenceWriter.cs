using System.Collections.Concurrent;
using System.Diagnostics;
using System.Threading.Channels;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Persistence;

/// <summary>Writes one batch in one transaction (the SQLite implementation lives in <c>Storage/</c>).</summary>
internal interface IPersistenceCommitter
{
    /// <summary>Commits <paramref name="batch"/> in one transaction; throws when it failed (nothing written).</summary>
    /// <param name="batch">The batch.</param>
    /// <param name="now">The write time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The write.</returns>
    Task CommitAsync(PersistenceBatch batch, DateTimeOffset now, CancellationToken cancellationToken);
}

/// <summary>Where Rooms hand their batches (M10 contract §10.6); safe from any thread, never blocks.</summary>
internal interface IPersistenceWriter
{
    /// <summary>Queues a batch.</summary>
    /// <param name="batch">The batch.</param>
    /// <returns>False when the queue is full or the writer has stopped (the Room keeps its records dirty).</returns>
    bool TryEnqueue(PersistenceBatch batch);
}

/// <summary>
/// The persistence writer (M10 contract §10.6, ADR 0075): one hosted service with a bounded queue
/// of <see cref="Capacity"/> batches, committed one at a time, each in one transaction. A failed
/// batch logs TAE8937 and is retried once; then the Room hears <c>succeeded: false</c> and keeps the
/// records dirty for its next flush. The graceful shutdown drains it (§10.7 step 3).
/// </summary>
internal sealed class PersistenceWriter : IPersistenceWriter, IHostedService, IAsyncDisposable
{
    /// <summary>The most queued batches (TUNED).</summary>
    public const int Capacity = 1024;

    private readonly Channel<PersistenceBatch> _queue = Channel.CreateBounded<PersistenceBatch>(
        new BoundedChannelOptions(Capacity) { SingleReader = true, FullMode = BoundedChannelFullMode.Wait });

    private readonly ConcurrentDictionary<long, PersistenceBatch> _pending = new();
    private readonly IPersistenceCommitter _committer;
    private readonly TimeProvider _time;
    private readonly ToyArtMetrics _metrics;
    private readonly ILogger _logger;
    private readonly Lock _gate = new();
    private Task? _loop;

    /// <summary>Creates a stopped writer; <see cref="StartAsync"/> starts it.</summary>
    /// <param name="committer">Writes one batch.</param>
    /// <param name="time">The clock of the write times.</param>
    /// <param name="metrics">The engine's instruments.</param>
    /// <param name="loggers">The logger factory (category <c>ToyArtEngine.Storage</c>).</param>
    public PersistenceWriter(IPersistenceCommitter committer, TimeProvider time, ToyArtMetrics metrics, ILoggerFactory loggers)
    {
        ArgumentNullException.ThrowIfNull(loggers);
        _committer = committer;
        _time = time;
        _metrics = metrics;
        _logger = loggers.CreateLogger(ToyArtLogCategories.Storage);
    }

    /// <summary>The batches queued or being written.</summary>
    public int PendingCount => _pending.Count;

    /// <inheritdoc/>
    public bool TryEnqueue(PersistenceBatch batch)
    {
        ArgumentNullException.ThrowIfNull(batch);
        _pending[batch.Id] = batch;
        if (_queue.Writer.TryWrite(batch))
        {
            return true;
        }

        _pending.TryRemove(batch.Id, out _);
        PersistenceLog.NotQueued(_logger, ToyArtErrorCodes.PersistenceWriteFailed, batch.Describe(), _queue.Reader.Completion.IsCompleted || _loop is null ? "stopped" : "full");
        return false;
    }

    /// <summary>Starts the write loop.</summary>
    /// <param name="cancellationToken">Unused: the loop runs until drained.</param>
    /// <returns>A completed task.</returns>
    public Task StartAsync(CancellationToken cancellationToken)
    {
        lock (_gate)
        {
            _loop ??= Task.Run(RunAsync, CancellationToken.None);
        }

        return Task.CompletedTask;
    }

    /// <summary>
    /// Host stop: drains what is still queued. The graceful shutdown (§10.7) has drained it already,
    /// because this service is registered before the realtime shutdown and so stops after it.
    /// </summary>
    /// <param name="cancellationToken">The host's stop token: gives up waiting when cancelled.</param>
    /// <returns>The drain.</returns>
    public async Task StopAsync(CancellationToken cancellationToken)
    {
        try
        {
            await DrainAsync(Timeout.InfiniteTimeSpan, cancellationToken).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            // The host gives up; what is left was reported by the graceful shutdown.
        }
    }

    /// <summary>
    /// Stops accepting batches and waits up to <paramref name="timeout"/> for every queued one to be
    /// written (§10.7 step 3).
    /// </summary>
    /// <param name="timeout">The longest wait.</param>
    /// <param name="cancellationToken">Gives up waiting.</param>
    /// <returns>The batches not written in time (empty when drained).</returns>
    public async Task<IReadOnlyList<string>> DrainAsync(TimeSpan timeout, CancellationToken cancellationToken)
    {
        _queue.Writer.TryComplete();
        Task loop;
        lock (_gate)
        {
            loop = _loop ?? Task.CompletedTask;
        }

        try
        {
            await loop.WaitAsync(timeout, _time, cancellationToken).ConfigureAwait(false);
        }
        catch (TimeoutException)
        {
            // Reported below: what is still pending was not written in time.
        }

        // Empty unless the wait timed out (or the writer never started, which leaves its queue unwritten).
        return [.. _pending.Values.OrderBy(batch => batch.Id).Select(batch => batch.Describe())];
    }

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        _queue.Writer.TryComplete();
        if (_loop is { } loop)
        {
            await loop.ConfigureAwait(false);
        }
    }

    private async Task RunAsync()
    {
        await foreach (var batch in _queue.Reader.ReadAllAsync().ConfigureAwait(false))
        {
            var succeeded = await WriteWithRetryAsync(batch).ConfigureAwait(false);
            _pending.TryRemove(batch.Id, out _);
            batch.Committed?.Invoke(batch.Id, succeeded);
        }
    }

    private async Task<bool> WriteWithRetryAsync(PersistenceBatch batch)
    {
        for (var attempt = 1; attempt <= 2; attempt++)
        {
            var started = Stopwatch.GetTimestamp();
            try
            {
                await _committer.CommitAsync(batch, _time.GetUtcNow(), CancellationToken.None).ConfigureAwait(false);
                _metrics.RecordPersistenceBatch(Stopwatch.GetElapsedTime(started).TotalMilliseconds);
                return true;
            }
#pragma warning disable CA1031 // Any storage failure is logged and retried; the Room keeps the records dirty.
            catch (Exception exception)
#pragma warning restore CA1031
            {
                _metrics.RecordPersistenceFailure();
                var error = ServerErrors.PersistenceWriteFailed(batch.WorldId, exception.Message);
                PersistenceLog.WriteFailed(_logger, error.Code, batch.Describe(), attempt, exception.Message, exception);
            }
        }

        return false;
    }
}
