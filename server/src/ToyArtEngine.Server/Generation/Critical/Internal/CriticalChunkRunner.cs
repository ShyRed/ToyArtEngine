using System.Collections.Concurrent;
using System.Data.Common;
using System.Globalization;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Runs one Chunk request on a generation worker (M12 contract §7.3): per step, resolve params,
/// compute the input hash, look up the cache, else run <c>Generate</c> with a linked
/// <c>StepTimeout</c> token, validate, check <c>MaxPayloadBytes</c> and upsert. Later steps see
/// earlier outputs. Any failure fails the whole request (no partial Critical Data).
/// </summary>
internal sealed class CriticalChunkRunner
{
    /// <summary>How many given-up runs of one Generator version may still run before new runs are refused (TAE8947).</summary>
    internal const int MaxAbandonedRuns = 2;

    private readonly ConcurrentDictionary<string, int> _abandoned = new(StringComparer.Ordinal);
    private readonly CriticalGeneratorRegistry _generators;
    private readonly ICriticalRecipeSource _recipes;
    private readonly CriticalDataRepository? _cache;
    private readonly IReadOnlyList<ICriticalOutputValidator> _validators;
    private readonly GenerationOptions _options;
    private readonly ToyArtMetrics? _metrics;
    private readonly ILogger _logger;
    private readonly TimeProvider _time;

    /// <summary>Creates a runner.</summary>
    /// <param name="generators">The registered Generators.</param>
    /// <param name="recipes">The Level Recipe source.</param>
    /// <param name="cache">The cache repository, or null when <c>Generation:Cache</c> is off.</param>
    /// <param name="validators">The payload validators (§8.4).</param>
    /// <param name="options">The generation options.</param>
    /// <param name="metrics">The engine metrics, or null (tests).</param>
    /// <param name="logger">The <c>ToyArtEngine.Generation</c> logger.</param>
    /// <param name="time">The clock of <c>created_at</c> and the elapsed times.</param>
    public CriticalChunkRunner(
        CriticalGeneratorRegistry generators,
        ICriticalRecipeSource recipes,
        CriticalDataRepository? cache,
        IEnumerable<ICriticalOutputValidator> validators,
        GenerationOptions options,
        ToyArtMetrics? metrics,
        ILogger logger,
        TimeProvider time)
    {
        _generators = generators;
        _recipes = recipes;
        _cache = cache;
        _validators = [.. validators];
        _options = options;
        _metrics = metrics;
        _logger = logger;
        _time = time;
    }

    /// <summary>Runs every critical step of the request's Recipe for its Chunk.</summary>
    /// <param name="request">The request.</param>
    /// <param name="cancellation">Cancelled when every caller detached or the server stops.</param>
    /// <returns>The outputs in step order.</returns>
    /// <exception cref="CriticalGenerationException">TAE8944–TAE8947, or a Generator's own code.</exception>
    public async Task<CriticalChunkResult> RunAsync(CriticalChunkRequest request, CancellationToken cancellation)
    {
        var started = _time.GetTimestamp();
        var chunk = ChunkText(request);
        IReadOnlyList<PlannedStep> plan;
        try
        {
            plan = CriticalStepPlanner.Plan(request.PinnedRecipe ?? _recipes.Get(request.Recipe), request, _generators);
        }
        catch (CriticalGenerationException exception)
        {
            CriticalGenerationLog.RequestFailed(_logger, exception.Code, request.Recipe, chunk, exception.Message);
            throw;
        }

        var earlier = new Dictionary<string, CriticalPayload>(StringComparer.Ordinal);
        var outputs = new List<CriticalStepResult>(plan.Count);
        var hits = 0;
        foreach (var step in plan)
        {
            cancellation.ThrowIfCancellationRequested();
            var stepStarted = _time.GetTimestamp();
            var key = new CriticalDataKey(request.WorldId, request.Chunk, request.Recipe, step.Step.Id);
            var inputHash = CriticalStepPlanner.InputHash(step.Generator.Name, step.Generator.Version, step.Seed, step.Params.Canonical, earlier);
            var payload = await ReadCacheAsync(key, step, inputHash, request, cancellation).ConfigureAwait(false);
            var fromCache = payload is not null;
            if (payload is null)
            {
                payload = await GenerateAsync(step, request, earlier, chunk, cancellation).ConfigureAwait(false);
                await WriteCacheAsync(key, step, inputHash, payload, request, cancellation).ConfigureAwait(false);
            }
            else
            {
                hits++;
            }

            var milliseconds = _time.GetElapsedTime(stepStarted).TotalMilliseconds;
            _metrics?.RecordCriticalGeneration(step.Generator.Name, fromCache, milliseconds);
            CriticalGenerationLog.StepFinished(_logger, step.Step.Id, step.Generator.Name, step.Generator.Version, request.Recipe, chunk, fromCache ? "hit" : "miss", milliseconds);
            earlier[step.Step.Id] = payload;
            outputs.Add(new CriticalStepResult(step.Step.Id, step.Generator.Name, step.Generator.Version, step.Seed, payload, fromCache));
        }

        var elapsed = _time.GetElapsedTime(started);
        CriticalGenerationLog.ChunkFinished(_logger, request.Recipe, chunk, outputs.Count, hits, elapsed.TotalMilliseconds);
        return new CriticalChunkResult(request.Chunk, request.Recipe, outputs, hits, elapsed);
    }

    /// <summary>Runs the Generator off the worker's thread with the step timeout; checks and returns its payload.</summary>
    private async Task<CriticalPayload> GenerateAsync(
        PlannedStep step, CriticalChunkRequest request, Dictionary<string, CriticalPayload> earlier, string chunk, CancellationToken cancellation)
    {
        var generator = step.Generator;
        var runKey = string.Create(CultureInfo.InvariantCulture, $"{generator.Name}@{generator.Version}");
        if (AbandonedRuns(runKey) is var stuck and >= MaxAbandonedRuns)
        {
            throw Fail(step, request, chunk, null, ServerErrors.CriticalGeneratorStuck(step.Step.Id, runKey, stuck));
        }

        using var stepCancellation = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        stepCancellation.CancelAfter(_options.StepTimeout);
        var context = new CriticalGenerationContext(
            request.Chunk, request.WorldSeed, step.Seed, step.Step.Id, step.Params, new Dictionary<string, CriticalPayload>(earlier, StringComparer.Ordinal), stepCancellation.Token);
        CriticalPayload payload;

        // Task.Run keeps a Generator that ignores its token from holding the worker past the timeout.
        var run = Task.Run(() => generator.Generate(context), CancellationToken.None);
        try
        {
            payload = await run.WaitAsync(_options.StepTimeout, stepCancellation.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
        {
            Abandon(runKey, run);
            throw;
        }
        catch (Exception exception) when (exception is TimeoutException || (exception is OperationCanceledException && stepCancellation.IsCancellationRequested))
        {
            // WaitAsync's timer can fire before CancelAfter's; cancel before the source is disposed
            // so a Generator that watches its token always stops.
            stepCancellation.Cancel();
            Abandon(runKey, run);
            throw Fail(step, request, chunk, null, ServerErrors.CriticalGenerationTimeout(step.Step.Id, generator.Name, _options.StepTimeout));
        }
        catch (CriticalGenerationException exception)
        {
            CriticalGenerationLog.StepFailed(_logger, exception, exception.Code, step.Step.Id, generator.Name, generator.Version, request.Recipe, step.Seed, chunk, exception.Message);
            throw;
        }
        catch (Exception exception)
        {
            throw Fail(step, request, chunk, exception, ServerErrors.CriticalGeneratorFailed(step.Step.Id, generator.Name, generator.Version, exception.Message));
        }

        // A Generator that watches its token returns as soon as the timeout cancels it, and that
        // return can complete WaitAsync before the cancellation does: its payload came too late,
        // so the step still timed out (or was cancelled by the caller).
        cancellation.ThrowIfCancellationRequested();
        if (stepCancellation.IsCancellationRequested)
        {
            throw Fail(step, request, chunk, null, ServerErrors.CriticalGenerationTimeout(step.Step.Id, generator.Name, _options.StepTimeout));
        }

        var problems = Check(generator, context, payload);
        if (problems.Count > 0)
        {
            throw Fail(step, request, chunk, null, ServerErrors.InvalidCriticalData(step.Step.Id, generator.Name, string.Join("; ", problems)));
        }

        return payload;
    }

    /// <summary>How many given-up runs of <paramref name="runKey"/> (<c>name@version</c>) still run.</summary>
    /// <param name="runKey">The Generator and version.</param>
    /// <returns>The count.</returns>
    internal int AbandonedRuns(string runKey) => _abandoned.TryGetValue(runKey, out var runs) ? runs : 0;

    /// <summary>
    /// Counts a run that was given up (timeout or superseded) while it still runs, until it ends: a
    /// Generator that ignores its token keeps a thread-pool thread, so after
    /// <see cref="MaxAbandonedRuns"/> of them further runs fail at once with TAE8947.
    /// </summary>
    private void Abandon(string runKey, Task run)
    {
        if (run.IsCompleted)
        {
            return;
        }

        var runs = _abandoned.AddOrUpdate(runKey, 1, (_, count) => count + 1);
        CriticalGenerationLog.RunAbandoned(_logger, runKey, runs);
        _ = run.ContinueWith(
            _ => _abandoned.AddOrUpdate(runKey, 0, (_, count) => Math.Max(0, count - 1)),
            CancellationToken.None,
            TaskContinuationOptions.ExecuteSynchronously,
            TaskScheduler.Default);
    }

    /// <summary>The §8.4 and size problems of a generated payload.</summary>
    private List<string> Check(ICriticalGenerator generator, CriticalGenerationContext context, CriticalPayload? payload)
    {
        if (payload is null)
        {
            return ["the Generator returned no payload"];
        }

        var problems = new List<string>();
        if (payload.DataTag != generator.DataTag)
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"its tag is {payload.DataTag}, but {generator.Name} declares {generator.DataTag}"));
        }

        if (payload.Bytes.Length > _options.MaxPayloadBytes)
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"{payload.Bytes.Length} bytes is more than Generation:MaxPayloadBytes ({_options.MaxPayloadBytes})"));
        }

        foreach (var validator in _validators)
        {
            try
            {
                problems.AddRange(validator.Validate(context, payload));
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                // A validator bug must not escape the request as an unexplained failure.
                problems.Add($"the output validator {validator.GetType().Name} threw: {exception.Message}");
            }
        }

        return problems;
    }

    private CriticalGenerationException Fail(PlannedStep step, CriticalChunkRequest request, string chunk, Exception? cause, ToyArtException error)
    {
        CriticalGenerationLog.StepFailed(_logger, cause, error.Code, step.Step.Id, step.Generator.Name, step.Generator.Version, request.Recipe, step.Seed, chunk, error.What);
        return CriticalGenerationException.From(error);
    }

    /// <summary>The cached payload when the row is a hit (§6.2), else null.</summary>
    private async Task<CriticalPayload?> ReadCacheAsync(
        CriticalDataKey key, PlannedStep step, string inputHash, CriticalChunkRequest request, CancellationToken cancellation)
    {
        if (_cache is null)
        {
            return null;
        }

        try
        {
            var row = await _cache.TryGetAsync(key, cancellation).ConfigureAwait(false);
            if (row is null || row.Generator != step.Generator.Name || row.GeneratorVersion != step.Generator.Version
                || row.Seed != step.Seed || row.InputHash != inputHash || row.DataTag != step.Generator.DataTag)
            {
                return null;
            }

            var payload = CriticalPayload.Decode(row.DataTag, row.Payload);
            return payload.Hash == row.PayloadHash ? payload : null;
        }
        catch (Exception exception) when (exception is DbException or CriticalGenerationException or InvalidDataException or ToyArtEngine.Protocol.ProtocolMessageException)
        {
            CriticalGenerationLog.CacheFailed(_logger, step.Step.Id, request.Recipe, exception.Message);
            return null;
        }
    }

    private async Task WriteCacheAsync(
        CriticalDataKey key, PlannedStep step, string inputHash, CriticalPayload payload, CriticalChunkRequest request, CancellationToken cancellation)
    {
        if (_cache is null)
        {
            return;
        }

        var row = new CriticalDataRow(
            key, step.Generator.Name, step.Generator.Version, step.Seed, inputHash, payload.DataTag, payload.Bytes.ToArray(), payload.Hash, _time.GetUtcNow());
        try
        {
            await _cache.UpsertAsync(row, cancellation).ConfigureAwait(false);
        }
        catch (DbException exception)
        {
            CriticalGenerationLog.CacheFailed(_logger, step.Step.Id, request.Recipe, exception.Message);
        }
    }

    private static string ChunkText(CriticalChunkRequest request) =>
        string.Create(CultureInfo.InvariantCulture, $"{request.Chunk.X},{request.Chunk.Z}");
}
