using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Backups;

/// <summary>
/// Runs <see cref="BackupService"/> every <c>Backups:Interval</c> on the injected <see cref="TimeProvider"/>
/// (M17 contract §10.2). The first backup is due one interval after start, so a restart does not take
/// one. A failed backup is logged and the schedule continues. On by default outside Development.
/// </summary>
internal sealed partial class BackupScheduler : BackgroundService
{
    private readonly BackupService _backups;
    private readonly TimeProvider _time;
    private readonly TimeSpan _interval;
    private readonly bool _enabled;
    private readonly ILogger _logger;
    private DateTimeOffset _nextDue;

    /// <summary>A scheduler over the backup service.</summary>
    public BackupScheduler(
        BackupService backups, TimeProvider time, IOptions<ToyArtOptions> options, IHostEnvironment environment, ILoggerFactory loggerFactory)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(environment);
        ArgumentNullException.ThrowIfNull(loggerFactory);
        _backups = backups;
        _time = time;
        _interval = options.Value.Backups.Interval;
        _enabled = IsEnabled(options.Value.Backups, environment);
        _logger = loggerFactory.CreateLogger(ToyArtLogCategories.Storage);
    }

    /// <summary><c>Backups:Enabled</c>, or "outside Development" when it is not set.</summary>
    /// <param name="options">The backup options.</param>
    /// <param name="environment">The host environment.</param>
    /// <returns>Whether scheduled backups run.</returns>
    public static bool IsEnabled(BackupOptions options, IHostEnvironment environment)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(environment);
        return options.Enabled ?? !environment.IsDevelopment();
    }

    /// <inheritdoc/>
    public override Task StartAsync(CancellationToken cancellationToken)
    {
        // Fixed here, before ExecuteAsync runs on its own thread, so the schedule starts with the host.
        _nextDue = _time.GetUtcNow() + _interval;
        return base.StartAsync(cancellationToken);
    }

    /// <inheritdoc/>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!_enabled)
        {
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            var wait = _nextDue - _time.GetUtcNow();
            if (wait > TimeSpan.Zero)
            {
                try
                {
                    await Task.Delay(wait, _time, stoppingToken).ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    return;
                }
            }

            await RunOnceAsync(stoppingToken).ConfigureAwait(false);
            var now = _time.GetUtcNow();
            _nextDue += _interval;
            if (_nextDue <= now)
            {
                _nextDue = now + _interval; // Never catch up with a burst after a long pause.
            }
        }
    }

    private async Task RunOnceAsync(CancellationToken stoppingToken)
    {
        try
        {
            await _backups.CreateAsync(BackupTriggers.Scheduled, null, stoppingToken).ConfigureAwait(false);
        }
        catch (ToyArtException error) when (error.Code == ToyArtErrorCodes.BackupAlreadyRunning)
        {
            LogSkipped(_logger);
        }
        catch (ToyArtException)
        {
            // TAE8515 was logged by the service; the schedule continues.
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Shutting down.
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            // Never let a backup stop the host (the default BackgroundServiceExceptionBehavior is StopHost).
            LogUnexpectedFailure(_logger, ToyArtErrorCodes.BackupFailed, exception);
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} Scheduled backup failed unexpectedly; the schedule continues")]
    private static partial void LogUnexpectedFailure(ILogger logger, string code, Exception exception);

    [LoggerMessage(Level = LogLevel.Information, Message = "Scheduled backup skipped: another backup is running")]
    private static partial void LogSkipped(ILogger logger);
}
