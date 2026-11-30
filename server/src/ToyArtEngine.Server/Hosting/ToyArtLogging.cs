using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// The console log format of §6.3 (SRV-19): JSON (<c>AddJsonConsole</c>, UTC ISO 8601 timestamps)
/// when <c>ToyArt:Logging:Json</c> is true, or unset outside Development; the simple console otherwise.
/// </summary>
internal static class ToyArtLogging
{
    /// <summary>The timestamp format of JSON log lines (UTC, ISO 8601 with milliseconds).</summary>
    public const string TimestampFormat = "yyyy-MM-ddTHH:mm:ss.fffZ";

    /// <summary>Whether the console writes JSON.</summary>
    /// <param name="json">The configured <c>Logging:Json</c>.</param>
    /// <param name="environment">The host environment.</param>
    /// <returns>True for JSON log lines.</returns>
    public static bool UsesJson(bool? json, IHostEnvironment environment)
    {
        ArgumentNullException.ThrowIfNull(environment);
        return json ?? !environment.IsDevelopment();
    }

    /// <summary>Adds the console logger in the chosen format.</summary>
    /// <param name="logging">The host's logging builder.</param>
    /// <param name="json">True for JSON lines.</param>
    public static void AddConsole(ILoggingBuilder logging, bool json)
    {
        ArgumentNullException.ThrowIfNull(logging);
        if (json)
        {
            logging.AddJsonConsole(console =>
            {
                console.UseUtcTimestamp = true;
                console.TimestampFormat = TimestampFormat;
            });
        }
        else
        {
            logging.AddSimpleConsole();
        }
    }
}
