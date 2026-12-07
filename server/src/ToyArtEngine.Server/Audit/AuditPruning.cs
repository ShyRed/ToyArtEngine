using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Audit;

/// <summary>
/// Deletes Audit Log entries older than <c>Audit:RetentionDays</c> (M17 contract §9.3): once when the
/// host starts, then every <see cref="Period"/> on the injected <see cref="TimeProvider"/>.
/// <c>RetentionDays = 0</c> keeps every entry.
/// </summary>
internal sealed partial class AuditPruning(
    AuditRepository repository,
    IOptions<ToyArtOptions> options,
    TimeProvider time,
    ILoggerFactory loggers) : BackgroundService
{
    /// <summary>The time between two prunes (TUNED).</summary>
    public static readonly TimeSpan Period = TimeSpan.FromHours(24);

    private readonly ILogger _logger = loggers.CreateLogger(ToyArtLogCategories.Server);

    /// <summary>Deletes the entries past the retention once.</summary>
    /// <param name="cancellationToken">Aborts the delete.</param>
    /// <returns>The number of deleted entries (0 when retention is off).</returns>
    public async Task<int> PruneOnceAsync(CancellationToken cancellationToken)
    {
        var days = options.Value.Audit.RetentionDays;
        if (days <= 0)
        {
            return 0;
        }

        var deleted = await repository.PruneAsync(time.GetUtcNow() - TimeSpan.FromDays(days), cancellationToken).ConfigureAwait(false);
        if (deleted > 0)
        {
            LogPruned(_logger, deleted, days);
        }

        return deleted;
    }

    /// <inheritdoc/>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await PruneOnceAsync(stoppingToken).ConfigureAwait(false);
            }
            catch (Exception exception) when (exception is not OperationCanceledException and not OutOfMemoryException)
            {
                LogPruneFailed(_logger, exception);
            }

            try
            {
                await Task.Delay(Period, time, stoppingToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                return;
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Deleted {Count} audit entries older than {Days} days")]
    private static partial void LogPruned(ILogger logger, int count, int days);

    [LoggerMessage(Level = LogLevel.Error, Message = "Pruning the audit log failed; the next attempt runs in 24 h")]
    private static partial void LogPruneFailed(ILogger logger, Exception exception);
}
