using System.ComponentModel;
using System.Diagnostics;
using System.Net.Sockets;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Dev;

/// <summary>
/// Starts Vite as a child process in Development (§5.3, ADR 0058): when <c>Dev:ViteCommand</c> is set
/// and nothing answers on <c>Dev:ViteUrl</c> within <see cref="ProbeTimeoutMilliseconds"/>, it runs
/// <c>ViteCommand ViteArguments…</c> in <c>ViteWorkingDirectory</c>, forwards its output to the
/// <c>ToyArtEngine.Server</c> log (prefix <c>vite:</c>) and kills the whole process tree when the
/// application stops. If Vite already answers, nothing is started. Registered in Development only (S10).
/// </summary>
internal sealed partial class ViteProcess(
    IOptions<ToyArtOptions> options,
    IHostEnvironment environment,
    IHostApplicationLifetime lifetime,
    ILoggerFactory loggerFactory) : IHostedService, IDisposable
{
    /// <summary>How long the startup probe waits for a TCP connect to the Vite URL. TUNED 300 ms.</summary>
    public const int ProbeTimeoutMilliseconds = 300;

    private readonly ILogger _logger = loggerFactory.CreateLogger(ToyArtLogCategories.Server);
    private Process? _process;

    /// <summary>True when this server started the Vite process.</summary>
    public bool Started => _process is not null;

    /// <inheritdoc/>
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        var dev = options.Value.Dev;
        if (!environment.IsDevelopment() || string.IsNullOrWhiteSpace(dev.ViteCommand))
        {
            return;
        }

        var viteUrl = new Uri(dev.ViteUrl);
        if (await AnswersAsync(viteUrl, cancellationToken).ConfigureAwait(false))
        {
            LogAlreadyRunning(_logger, dev.ViteUrl);
            return;
        }

        var startInfo = new ProcessStartInfo(dev.ViteCommand)
        {
            WorkingDirectory = Path.GetFullPath(Path.Combine(environment.ContentRootPath, dev.ViteWorkingDirectory ?? ".")),
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        foreach (var argument in dev.ViteArguments)
        {
            startInfo.ArgumentList.Add(argument);
        }

        try
        {
            var process = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
            process.OutputDataReceived += (_, line) => LogOutput(line.Data, LogLevel.Information);
            process.ErrorDataReceived += (_, line) => LogOutput(line.Data, LogLevel.Warning);
            process.Start();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            _process = process;
            var arguments = string.Join(' ', dev.ViteArguments);
            LogStarted(_logger, dev.ViteCommand, arguments, startInfo.WorkingDirectory);
            lifetime.ApplicationStopping.Register(Stop);
        }
        catch (Exception exception) when (exception is Win32Exception or InvalidOperationException)
        {
            // The proxy keeps answering with the TAE8507 page; the log says why Vite is missing.
            LogStartFailed(_logger, ToyArtErrorCodes.ViteUnreachable, dev.ViteCommand, exception.Message);
        }
    }

    /// <inheritdoc/>
    public Task StopAsync(CancellationToken cancellationToken)
    {
        Stop();
        return Task.CompletedTask;
    }

    /// <inheritdoc/>
    public void Dispose()
    {
        Stop();
        _process?.Dispose();
    }

    /// <summary>True when a TCP connect to the URL's host and port succeeds within <see cref="ProbeTimeoutMilliseconds"/>.</summary>
    /// <param name="url">The Vite URL.</param>
    /// <param name="cancellationToken">Aborts the probe.</param>
    /// <returns>Whether something listens there.</returns>
    public static async Task<bool> AnswersAsync(Uri url, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(url);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(ProbeTimeoutMilliseconds);
        using var client = new TcpClient();
        try
        {
            await client.ConnectAsync(url.Host, url.Port, timeout.Token).ConfigureAwait(false);
            return true;
        }
        catch (Exception exception) when (exception is SocketException or OperationCanceledException)
        {
            cancellationToken.ThrowIfCancellationRequested();
            return false;
        }
    }

    private void Stop()
    {
        var process = _process;
        if (process is null)
        {
            return;
        }

        try
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
            }
        }
        catch (Exception exception) when (exception is InvalidOperationException or Win32Exception)
        {
            // Already gone.
        }
    }

    private void LogOutput(string? line, LogLevel level)
    {
        if (!string.IsNullOrEmpty(line))
        {
            LogViteLine(_logger, level, line);
        }
    }

    [LoggerMessage(Message = "vite: {Line}")]
    private static partial void LogViteLine(ILogger logger, LogLevel level, string line);

    [LoggerMessage(Level = LogLevel.Information, Message = "Vite already answers at {ViteUrl}; not starting it")]
    private static partial void LogAlreadyRunning(ILogger logger, string viteUrl);

    [LoggerMessage(Level = LogLevel.Information, Message = "Started Vite: {Command} {Arguments} in {WorkingDirectory}")]
    private static partial void LogStarted(ILogger logger, string command, string arguments, string workingDirectory);

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Could not start Vite with {Command}: {Reason}")]
    private static partial void LogStartFailed(ILogger logger, string code, string command, string reason);
}
