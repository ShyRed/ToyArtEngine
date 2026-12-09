using System.Threading.Channels;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Generation hosting (M12 contract §7.3, SRV-16): <c>Generation:Workers</c> background tasks take
/// Chunk requests from two bounded queues, <see cref="CriticalPriority.Now"/> always before
/// <see cref="CriticalPriority.Ahead"/>. Equal requests in flight share one run; a caller's
/// cancellation only detaches that caller, and the run is cancelled when no caller is left. The
/// workers run the cache janitor before their first request. On stop the service refuses new
/// requests and cancels queued and running ones.
/// </summary>
internal sealed class CriticalGenerationService : ICriticalDataProvider, IHostedService, IAsyncDisposable
{
    /// <summary>The capacity of each priority queue.</summary>
    public const int QueueCapacity = 256;

    private readonly CriticalChunkRunner _runner;
    private readonly CriticalCacheJanitor? _janitor;
    private readonly int _workerCount;
    private readonly ILogger _logger;
    private readonly Channel<Flight> _now = NewQueue();
    private readonly Channel<Flight> _ahead = NewQueue();
    private readonly SemaphoreSlim _available = new(0);
    private readonly CancellationTokenSource _stopping = new();

    // Read instead of _stopping.Token: a token stays usable after its source is disposed.
    private readonly CancellationToken _stoppingToken;
    private readonly Lock _gate = new();
    private readonly Dictionary<string, Flight> _flights = new(StringComparer.Ordinal);
    private Task[]? _workers;
    private Task _janitorRun = Task.CompletedTask;
    private int _queued;
    private bool _stopped;

    /// <summary>The DI constructor.</summary>
    /// <param name="generators">The registered Generators (TAE8942 on a duplicate name).</param>
    /// <param name="recipes">The Level Recipe source.</param>
    /// <param name="repository">The cache table.</param>
    /// <param name="validators">The payload validators.</param>
    /// <param name="options">The engine options (<c>Generation</c>).</param>
    /// <param name="metrics">The engine metrics.</param>
    /// <param name="loggers">The logger factory.</param>
    public CriticalGenerationService(
        CriticalGeneratorRegistry generators,
        ICriticalRecipeSource recipes,
        CriticalDataRepository repository,
        IEnumerable<ICriticalOutputValidator> validators,
        IOptions<ToyArtOptions> options,
        ToyArtMetrics metrics,
        ILoggerFactory loggers)
        : this(generators, recipes, repository, validators, options.Value.Generation ?? new GenerationOptions(), metrics, loggers.CreateLogger(ToyArtLogCategories.Generation), TimeProvider.System)
    {
    }

    /// <summary>A service over explicit parts (tests).</summary>
    /// <param name="generators">The registered Generators.</param>
    /// <param name="recipes">The Level Recipe source.</param>
    /// <param name="repository">The cache table (used only when <see cref="GenerationOptions.Cache"/> is on).</param>
    /// <param name="validators">The payload validators.</param>
    /// <param name="options">The generation options.</param>
    /// <param name="metrics">The engine metrics, or null.</param>
    /// <param name="logger">The <c>ToyArtEngine.Generation</c> logger.</param>
    /// <param name="time">The clock.</param>
    internal CriticalGenerationService(
        CriticalGeneratorRegistry generators,
        ICriticalRecipeSource recipes,
        CriticalDataRepository repository,
        IEnumerable<ICriticalOutputValidator> validators,
        GenerationOptions options,
        ToyArtMetrics? metrics,
        ILogger logger,
        TimeProvider time)
    {
        ArgumentNullException.ThrowIfNull(options);
        _stoppingToken = _stopping.Token;
        var cache = options.Cache ? repository : null;
        _runner = new CriticalChunkRunner(generators, recipes, cache, validators, options, metrics, logger, time);
        _janitor = cache is null ? null : new CriticalCacheJanitor(generators, cache, logger);
        _workerCount = Math.Max(1, options.Workers);
        _logger = logger;
        metrics?.ObserveCriticalQueue(() => Volatile.Read(ref _queued));
    }

    /// <summary>Requests waiting for a worker (<c>toyart.critical.queue.length</c>).</summary>
    public int QueueLength => Volatile.Read(ref _queued);

    /// <summary>Completes when the cache janitor finished (it starts with the workers).</summary>
    public Task JanitorRun => _janitorRun;

    /// <inheritdoc/>
    public async Task<CriticalChunkResult> GetAsync(CriticalChunkRequest request, CancellationToken cancellation = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Overrides);
        EnsureStarted();
        Flight flight;
        var created = false;
        lock (_gate)
        {
            if (_stopped)
            {
                throw new OperationCanceledException("The critical generation service has stopped.", _stoppingToken);
            }

            var key = Flight.KeyOf(request);
            if (!_flights.TryGetValue(key, out flight!))
            {
                flight = new Flight(key, request, CancellationTokenSource.CreateLinkedTokenSource(_stoppingToken));
                _flights.Add(key, flight);
                created = true;
            }

            flight.Callers++;
        }

        if (created)
        {
            await EnqueueAsync(flight).ConfigureAwait(false);
        }

        try
        {
            return await flight.Completion.Task.WaitAsync(cancellation).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
        {
            Detach(flight);
            throw;
        }
    }

    /// <inheritdoc/>
    public Task StartAsync(CancellationToken cancellationToken)
    {
        EnsureStarted();
        return Task.CompletedTask;
    }

    /// <inheritdoc/>
    public async Task StopAsync(CancellationToken cancellationToken)
    {
        Task[] workers;
        lock (_gate)
        {
            if (_stopped)
            {
                return;
            }

            _stopped = true;
            workers = _workers ?? [];
        }

        await _stopping.CancelAsync().ConfigureAwait(false);
        try
        {
            await Task.WhenAll(workers).WaitAsync(cancellationToken).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            // The host's budget ran out; the workers end on their own.
        }

        CancelQueued(_now.Reader);
        CancelQueued(_ahead.Reader);
        lock (_gate)
        {
            foreach (var flight in _flights.Values)
            {
                flight.Completion.TrySetCanceled(_stoppingToken);
            }

            _flights.Clear();
        }
    }

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        await StopAsync(CancellationToken.None).ConfigureAwait(false);

        // The host's StopAsync may still wait for the workers (this StopAsync then returned at
        // once), or may have given up on its budget: the workers read the stopping token and the
        // queue semaphore until they end, so neither is freed before they do.
        Task[] workers;
        lock (_gate)
        {
            workers = [.. _workers ?? [], _janitorRun];
        }

        await Task.WhenAll(workers).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
        _stopping.Dispose();
        _available.Dispose();
    }

    private static Channel<Flight> NewQueue() =>
        Channel.CreateBounded<Flight>(new BoundedChannelOptions(QueueCapacity) { FullMode = BoundedChannelFullMode.Wait });

    private void EnsureStarted()
    {
        lock (_gate)
        {
            if (_workers is not null || _stopped)
            {
                return;
            }

            _janitorRun = _janitor is null ? Task.CompletedTask : Task.Run(() => _janitor.RunAsync(_stoppingToken));
            _workers = [.. Enumerable.Range(0, _workerCount).Select(_ => Task.Run(WorkAsync))];
        }
    }

    private async Task EnqueueAsync(Flight flight)
    {
        var queue = flight.Request.Priority == CriticalPriority.Now ? _now : _ahead;
        Interlocked.Increment(ref _queued);
        try
        {
            await queue.Writer.WriteAsync(flight, _stoppingToken).ConfigureAwait(false);
            _available.Release();
        }
        catch (OperationCanceledException)
        {
            Interlocked.Decrement(ref _queued);
            flight.Completion.TrySetCanceled(_stoppingToken);
        }
    }

    private async Task WorkAsync()
    {
        try
        {
            await _janitorRun.ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        while (true)
        {
            try
            {
                await _available.WaitAsync(_stoppingToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                return;
            }

            if (!_now.Reader.TryRead(out var flight) && !_ahead.Reader.TryRead(out flight))
            {
                continue;
            }

            Interlocked.Decrement(ref _queued);
            await RunAsync(flight).ConfigureAwait(false);
        }
    }

    private async Task RunAsync(Flight flight)
    {
        CriticalChunkResult? result = null;
        Exception? failure = null;
        try
        {
            flight.Cancel.Token.ThrowIfCancellationRequested();
            result = await _runner.RunAsync(flight.Request, flight.Cancel.Token).ConfigureAwait(false);
        }
        catch (Exception exception)
        {
            if (exception is not OperationCanceledException and not CriticalGenerationException)
            {
                CriticalGenerationLog.RequestFailed(_logger, ToyArtErrorCodes.CriticalGeneratorFailed, flight.Request.Recipe, flight.Request.Chunk.ToString(), exception.Message);
            }

            failure = exception;
        }
        finally
        {
            // Leave the in-flight table before completing: a caller resumed by the completion may
            // send an equal request at once, which must start a new run instead of joining this one.
            lock (_gate)
            {
                if (_flights.TryGetValue(flight.Key, out var current) && ReferenceEquals(current, flight))
                {
                    _flights.Remove(flight.Key);
                }

                flight.Done = true;
                flight.Cancel.Dispose();
            }
        }

        if (failure is OperationCanceledException canceled)
        {
            flight.Completion.TrySetCanceled(canceled.CancellationToken);
        }
        else if (failure is not null)
        {
            flight.Completion.TrySetException(failure);
        }
        else
        {
            flight.Completion.TrySetResult(result!);
        }
    }

    private void Detach(Flight flight)
    {
        lock (_gate)
        {
            flight.Callers--;
            if (flight.Callers > 0 || flight.Done)
            {
                return;
            }

            if (_flights.TryGetValue(flight.Key, out var current) && ReferenceEquals(current, flight))
            {
                _flights.Remove(flight.Key);
            }
        }

        // Outside the lock: cancellation callbacks may run the worker's continuation inline.
        try
        {
            flight.Cancel.Cancel();
        }
        catch (ObjectDisposedException)
        {
            // The run finished meanwhile; nothing to cancel.
        }
    }

    private static void CancelQueued(ChannelReader<Flight> reader)
    {
        while (reader.TryRead(out var flight))
        {
            flight.Completion.TrySetCanceled();
        }
    }
}
